/** Operational Retell webhook stays closed unless this flag is exactly "true". */
export function retellVoiceWebhookEnabled(
  flag: string | undefined = process.env.TELLOYA_VOICE_WEBHOOK_ENABLED,
): boolean {
  return flag === "true"
}
