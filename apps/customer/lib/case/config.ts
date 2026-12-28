import "server-only"

import {
  DEV_EVIDENCE_BUCKET,
  PROD_EVIDENCE_BUCKET,
  identifiesProductionEvidenceBucket,
  looksLikeProductionEvidenceRole,
  matchesApprovedCustomerEvidenceRole,
} from "../../../../lib/isolation/resources"

export type CustomerEvidenceAwsConfig = { region: string; bucket: string; roleArn: string }

export { DEV_EVIDENCE_BUCKET, PROD_EVIDENCE_BUCKET }

function evidenceEnvironmentMatches(bucket: string, roleArn: string) {
  const environment = process.env.VERCEL_ENV
  const production = environment === "production"
  if (identifiesProductionEvidenceBucket(bucket) || looksLikeProductionEvidenceRole(roleArn)) {
    return production
      && bucket === PROD_EVIDENCE_BUCKET
      && matchesApprovedCustomerEvidenceRole(roleArn, true)
  }
  if (production) return false
  if (environment === "preview" || environment === "development") {
    return bucket === DEV_EVIDENCE_BUCKET && matchesApprovedCustomerEvidenceRole(roleArn, false)
  }
  return !identifiesProductionEvidenceBucket(bucket) && !looksLikeProductionEvidenceRole(roleArn)
}

export function customerEvidenceAwsConfig(): CustomerEvidenceAwsConfig | null {
  if (process.env.AWS_ACCESS_KEY_ID || process.env.AWS_SECRET_ACCESS_KEY || process.env.AWS_SESSION_TOKEN) return null
  const region = process.env.AWS_REGION, bucket = process.env.AWS_EVIDENCE_BUCKET, roleArn = process.env.AWS_CUSTOMER_EVIDENCE_ROLE_ARN
  if (!region || !bucket || !roleArn) return null
  if (!/^arn:aws:iam::\d+:role\/[A-Za-z0-9+=,.@_-]+$/.test(roleArn)) return null
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) return null
  if (!evidenceEnvironmentMatches(bucket, roleArn)) return null
  return { region, bucket, roleArn }
}
