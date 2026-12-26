import { describe,expect,it,vi,afterEach } from "vitest"
import { persistGeneralEnquiry,type GeneralIntakeOptions } from "./intake"
import { ENQUIRY_UNAVAILABLE } from "@/lib/enquiry-delivery"
import { GENERAL_ENQUIRY_PERSISTENCE_KEYS, type EnquiryInput } from "@/lib/enquiry"
const data:EnquiryInput={fullName:"Alex",email:"alex@example.com",phone:"",businessName:"Bakery",country:"",service:"general",subject:"general-question",details:"Please explain the service.",websiteUrl:"",businessProfileUrl:"",reviewUrl:"",source:"contact",informationAccurate:false,privacyAccepted:false}
const key="22222222-2222-4222-8222-222222222222",id="33333333-3333-4333-8333-333333333333"
const config={apiKey:"test",fromEmail:"hello@example.com",toEmail:"cases@example.com",ready:true,sendCustomerAck:false}
afterEach(()=>{vi.unstubAllEnvs();vi.useRealTimers()})
function setup(){const create=vi.fn().mockResolvedValue({status:"created",id,attempt:key,sendAck:false}),finish=vi.fn().mockResolvedValue(undefined),send=vi.fn().mockResolvedValue({ok:true,id:"email-id"});return {create,finish,send,options:{create,finish,provider:{send},config,nodeEnv:"test"} satisfies GeneralIntakeOptions}}
describe("durable general intake",()=>{
 it("commits before sending and honours a disabled acknowledgement",async()=>{const s=setup();await persistGeneralEnquiry(data,key,s.options);expect(s.create.mock.invocationCallOrder[0]).toBeLessThan(s.send.mock.invocationCallOrder[0]);expect(s.send).toHaveBeenCalledTimes(1);expect(s.finish).toHaveBeenCalledWith(id,key,"SENT","SKIPPED")})
 it("returns success when internal email fails after persistence",async()=>{const s=setup();s.send.mockResolvedValue({ok:false,reason:"rejected"});expect(await persistGeneralEnquiry(data,key,s.options)).toMatchObject({ok:true,persisted:true});expect(s.finish).toHaveBeenCalledWith(id,key,"FAILED","SKIPPED")})
 it("does not send on a duplicate or expose its record ID",async()=>{const s=setup();s.create.mockResolvedValue({status:"existing"});expect(await persistGeneralEnquiry(data,key,s.options)).toEqual({ok:true,persisted:true,message:"Your enquiry has been received."});expect(s.send).not.toHaveBeenCalled()})
 it("does not send if saving fails or the payload conflicts",async()=>{const s=setup();s.create.mockRejectedValue(new Error("private database error"));expect((await persistGeneralEnquiry(data,key,s.options)).ok).toBe(false);expect(s.send).not.toHaveBeenCalled();s.create.mockResolvedValue({status:"conflict"});expect((await persistGeneralEnquiry(data,key,s.options)).ok).toBe(false)})
 it("keeps the enquiry received even if outcome recording fails",async()=>{const s=setup();s.finish.mockRejectedValue(new Error("ledger unavailable"));expect((await persistGeneralEnquiry(data,key,s.options)).ok).toBe(true)})
 it("sends acknowledgement only when requested in the saved policy",async()=>{const s=setup();s.create.mockResolvedValue({status:"created",id,attempt:key,sendAck:true});await persistGeneralEnquiry(data,key,{...s.options,config:{...config,sendCustomerAck:true}});expect(s.send).toHaveBeenCalledTimes(2);expect(s.finish).toHaveBeenCalledWith(id,key,"SENT","SENT")})
 it("bounds uncertain provider calls and records unknown rather than retrying",async()=>{vi.useFakeTimers();const s=setup();s.send.mockImplementation(()=>new Promise(()=>{}));const pending=persistGeneralEnquiry(data,key,s.options);await vi.advanceTimersByTimeAsync(8001);expect((await pending).ok).toBe(true);expect(s.finish).toHaveBeenCalledWith(id,key,"UNKNOWN","SKIPPED")})
 it("fails closed in production without storage",async()=>{vi.stubEnv("SUPABASE_URL","");vi.stubEnv("SUPABASE_SECRET_KEY","");expect((await persistGeneralEnquiry(data,key,{nodeEnv:"production"})).ok).toBe(false)})
 it("reports a created receipt without changing the customer result",async()=>{const s=setup();const seen:string[]=[];const result=await persistGeneralEnquiry(data,key,{...s.options,onReceipt(receipt){seen.push(receipt.status)}});expect(seen).toEqual(["created"]);expect(result).toMatchObject({ok:true,persisted:true,message:"Your enquiry has been received."});expect(result).not.toHaveProperty("leadConversion")})
 it("reports an existing receipt and still omits the record id",async()=>{const s=setup();s.create.mockResolvedValue({status:"existing",id,enquiryRef:"TY-26-ABCDEF"});const seen:string[]=[];expect(await persistGeneralEnquiry(data,key,{...s.options,onReceipt(receipt){seen.push(receipt.status)}})).toEqual({ok:true,persisted:true,message:"Your enquiry has been received.",enquiryRef:"TY-26-ABCDEF"});expect(seen).toEqual(["existing"]);expect(s.send).not.toHaveBeenCalled()})
 it("stores homepage and contact payloads without supportModel",async()=>{
  const s=setup()
  await persistGeneralEnquiry({...data,supportModel:"managed"},key,s.options)
  const stored=s.create.mock.calls[0][1] as Record<string,unknown>
  expect(Object.keys(stored).sort()).toEqual([...GENERAL_ENQUIRY_PERSISTENCE_KEYS].sort())
  expect(stored).not.toHaveProperty("supportModel")
  expect(JSON.stringify(stored)).not.toContain("supportModel")
  s.create.mockClear()
  await persistGeneralEnquiry({...data,source:"homepage",service:"review-protection",supportModel:"guided"},key,s.options)
  const homepage=s.create.mock.calls[0][1] as Record<string,unknown>
  expect(homepage.source).toBe("homepage")
  expect(homepage).not.toHaveProperty("supportModel")
 })
 it("does not ask the customer to reload after an invalid or conflicting payload",async()=>{
  const s=setup()
  s.create.mockResolvedValue({status:"invalid"})
  const invalid=await persistGeneralEnquiry(data,key,s.options)
  expect(invalid).toEqual({ok:false,message:ENQUIRY_UNAVAILABLE})
  s.create.mockResolvedValue({status:"conflict"})
  const conflict=await persistGeneralEnquiry(data,key,s.options)
  expect(conflict.ok).toBe(false)
  expect(conflict.message).not.toMatch(/reload/i)
 })
 it("does not pass a Telloya payload through the marketing allowlist",async()=>{
  const s=setup()
  const telloya={...data,source:"telloya" as EnquiryInput["source"],planTier:"basic",product:"telloya",privacyAccepted:true}
  await persistGeneralEnquiry(telloya,key,s.options)
  expect(s.create.mock.calls[0][1]).toMatchObject({source:"telloya",planTier:"basic",product:"telloya"})
 })
})
