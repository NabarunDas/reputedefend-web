import { storedWebsiteDisplay } from "@/lib/records/model"

/** Website from the stored enquiry. Link only when safeWebUrl accepts it. */
export function EnquiryWebsiteRow({ value }: { value: string | null | undefined }) {
  const stored = storedWebsiteDisplay(value)
  if (!stored) return null
  return <>
    <dt>Website</dt>
    <dd>
      {stored.href
        ? <a href={stored.href} target="_blank" rel="noopener noreferrer">{stored.text} (new tab)</a>
        : stored.text}
    </dd>
  </>
}
