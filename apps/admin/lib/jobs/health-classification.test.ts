import { describe, expect, it } from "vitest"
import { reportedWorkerHealth } from "./model"

describe("worker health classification", () => {
  it("does not describe the production-only worker as a failed DEV worker", () => {
    expect(reportedWorkerHealth({
      workerName: "admin-jobs",
      environment: "preview",
      status: "LATE",
      lastError: "scheduler closed",
      viewingEnvironment: "preview",
    })).toBe("Intentionally disabled")
    expect(reportedWorkerHealth({
      workerName: "payment-events",
      environment: "preview",
      status: "LATE",
      lastError: "scheduler closed",
      viewingEnvironment: "preview",
    })).toBe("Intentionally disabled")
  })

  it("keeps a late DEV payment worker distinct from a healthy mail dispatcher", () => {
    expect(reportedWorkerHealth({
      workerName: "dev-payment-events",
      environment: "preview",
      status: "LATE",
      viewingEnvironment: "preview",
    })).toBe("Late")
    expect(reportedWorkerHealth({
      workerName: "dev-mail-dispatch",
      environment: "preview",
      status: "HEALTHY",
      viewingEnvironment: "preview",
    })).toBe("Healthy")
  })

  it("reports a recorded error as failed, and a missing worker as not configured", () => {
    expect(reportedWorkerHealth({
      workerName: "dev-payment-events",
      environment: "preview",
      status: "LATE",
      lastError: "claim failed",
      viewingEnvironment: "preview",
    })).toBe("Failed")
    expect(reportedWorkerHealth({
      workerName: "dev-payment-events",
      environment: "preview",
      status: "NEVER_RUN",
      viewingEnvironment: "preview",
    })).toBe("Not configured")
    expect(reportedWorkerHealth({
      workerName: "dev-payment-events",
      environment: "preview",
      status: null,
      viewingEnvironment: "preview",
    })).toBe("Unknown")
  })
})
