"use client"

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react"
import {
  Headphones,
  PhoneCall,
  PhoneForwarded,
  PhoneIncoming,
} from "lucide-react"
import {
  DEMO_DISCLOSURE,
  DEMO_INITIAL_FRAME,
  DEMO_SCRIPT_VERSION,
  canAdvanceDemoFrame,
  demoAnsweredCopy,
  demoDecisionCopy,
  demoDedicatedNotes,
  demoJourneyStages,
  demoJourneyStatus,
  demoMethodTabs,
  demoMissedCopy,
  demoPageCopy,
  demoPreambleSteps,
  demoProgressLabel,
  demoReceptionBeats,
  demoLead,
  framesEqual,
  isDemoStart,
  nextDemoFrame,
  previousDemoFrame,
  stageForDemoFrame,
  type DemoConnectionMethod,
  type DemoFrame,
} from "@/lib/demo-script"
import styles from "./demo.module.css"

type FocusTarget = "next" | "answer" | "busy" | "explore" | "summary"

export function DemoExperience({ managedEnabled = false }: { managedEnabled?: boolean }) {
  const [method, setMethod] = useState<DemoConnectionMethod>("existing")
  const [frame, setFrame] = useState<DemoFrame>(DEMO_INITIAL_FRAME)
  const pendingFocus = useRef<FocusTarget | null>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const answerRef = useRef<HTMLButtonElement>(null)
  const busyRef = useRef<HTMLButtonElement>(null)
  const exploreRef = useRef<HTMLButtonElement>(null)
  const summaryRef = useRef<HTMLHeadingElement>(null)
  const summaryOrigin = useRef<DemoFrame | null>(null)
  const statusId = useId()
  const tabId = useId()
  const panelId = useId()
  const activeMethod = managedEnabled ? method : "existing"
  const preamble = demoPreambleSteps(activeMethod)
  const stages = demoJourneyStages(activeMethod)
  const currentStage = stageForDemoFrame(frame)
  const canAdvance = canAdvanceDemoFrame(activeMethod, frame)
  const atStart = isDemoStart(frame)
  const onRing = frame.kind === "preamble" && frame.step === "ring"
  const onAnswered = frame.kind === "answered"
  const onSummary = frame.kind === "summary"
  const primaryLabel = frame.kind === "preamble" && !onRing ? demoDecisionCopy.seeNext : demoDecisionCopy.nextStep
  const currentPreamble = frame.kind === "preamble" ? preamble.find((step) => step.id === frame.step) : null
  const conversationBeat = frame.kind === "conversation" ? demoReceptionBeats[frame.index] : null
  const outcomeCopy = onAnswered ? demoAnsweredCopy[activeMethod] : frame.kind === "missed" ? demoMissedCopy[activeMethod] : null

  useEffect(() => {
    const target = pendingFocus.current
    pendingFocus.current = null
    if (target === "next") nextRef.current?.focus()
    if (target === "answer") answerRef.current?.focus()
    if (target === "busy") busyRef.current?.focus()
    if (target === "explore") exploreRef.current?.focus()
    if (target === "summary") summaryRef.current?.focus()
  }, [frame, activeMethod])

  function selectMethod(nextMethod: DemoConnectionMethod) {
    if (!managedEnabled || nextMethod === activeMethod) return
    pendingFocus.current = null
    summaryOrigin.current = null
    setMethod(nextMethod)
    setFrame(DEMO_INITIAL_FRAME)
  }

  function advance() {
    setFrame((current) => {
      const next = nextDemoFrame(activeMethod, current)
      if (!next) return current
      pendingFocus.current = next.kind === "preamble" && next.step === "ring" ? "answer" : next.kind === "summary" ? "summary" : "next"
      return next
    })
  }

  function retreat() {
    setFrame((current) => {
      if (isDemoStart(current)) return current
      const previous = current.kind === "summary" && summaryOrigin.current
        ? summaryOrigin.current
        : previousDemoFrame(activeMethod, current)
      summaryOrigin.current = null
      pendingFocus.current = previous.kind === "preamble" && previous.step === "ring"
        ? "answer"
        : previous.kind === "answered"
          ? "explore"
          : previous.kind === "summary"
            ? "summary"
            : "next"
      return previous
    })
  }

  function replay() {
    pendingFocus.current = "next"
    summaryOrigin.current = null
    setFrame(DEMO_INITIAL_FRAME)
  }

  function chooseAnswer() {
    pendingFocus.current = "explore"
    setFrame({ kind: "answered" })
  }

  function chooseBusy() {
    pendingFocus.current = "next"
    summaryOrigin.current = null
    setFrame({ kind: "missed" })
  }

  function returnToRing() {
    pendingFocus.current = "answer"
    summaryOrigin.current = null
    setFrame({ kind: "preamble", step: "ring" })
  }

  function showSummary() {
    pendingFocus.current = "summary"
    summaryOrigin.current = framesEqual(frame, { kind: "summary" }) ? summaryOrigin.current : frame
    setFrame({ kind: "summary" })
  }

  function onPlayerKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.target instanceof HTMLElement && event.target.closest("a, [role='tab']")) return
    if (event.key === "ArrowRight") {
      event.preventDefault()
      if (onRing || onAnswered || onSummary) return
      if (canAdvance) advance()
    } else if (event.key === "ArrowLeft") {
      event.preventDefault()
      retreat()
    }
  }

  function onTabListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!managedEnabled) return
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "Home" && event.key !== "End") return
    event.preventDefault()
    const order: DemoConnectionMethod[] = ["existing", "dedicated"]
    const current = order.indexOf(activeMethod)
    let nextIndex = current
    if (event.key === "ArrowRight") nextIndex = (current + 1) % order.length
    if (event.key === "ArrowLeft") nextIndex = (current - 1 + order.length) % order.length
    if (event.key === "Home") nextIndex = 0
    if (event.key === "End") nextIndex = order.length - 1
    selectMethod(order[nextIndex])
    const nextTab = event.currentTarget.querySelector<HTMLElement>(`[data-method="${order[nextIndex]}"]`)
    nextTab?.focus()
  }

  const SceneIcon = currentPreamble?.id === "connect"
    ? PhoneForwarded
    : currentPreamble?.id === "ring"
      ? PhoneIncoming
      : PhoneCall

  return (
    <div className={styles.experience}>
      {managedEnabled ? (
        <div
          className={styles.methodTabs}
          role="tablist"
          aria-label="Telephone connection method"
          onKeyDown={onTabListKeyDown}
        >
          {([demoMethodTabs.existing, demoMethodTabs.dedicated] as const).map((tab) => {
            const selected = activeMethod === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`${tabId}-${tab.id}`}
                aria-selected={selected}
                aria-controls={panelId}
                tabIndex={selected ? 0 : -1}
                data-method={tab.id}
                className={`${styles.methodTab} ${selected ? styles.methodTabActive : ""}`}
                onClick={() => selectMethod(tab.id)}
              >
                <span className={styles.methodTabLabel}>{tab.label}</span>
                <span className={styles.methodTabSupport}>{tab.support}</span>
              </button>
            )
          })}
        </div>
      ) : null}

      <p className={styles.walkthroughHeadline}>{demoPageCopy.walkthroughHeadline}</p>
      <p className={styles.walkthroughLead}>{demoPageCopy.walkthroughLead}</p>
      <p id="demo-disclosure" className={styles.disclosure} role="note">
        {DEMO_DISCLOSURE}
      </p>
      <p className={styles.fiction}>{demoPageCopy.fictionNote}</p>

      <section
        className={styles.player}
        aria-labelledby="demo-player-title"
        data-script-version={DEMO_SCRIPT_VERSION}
        data-connection-method={activeMethod}
        data-demo-frame={frame.kind === "preamble" ? frame.step : frame.kind === "conversation" ? `conversation-${frame.index}` : frame.kind}
        onKeyDown={onPlayerKeyDown}
      >
        <div className={styles.rail}>
          <h3 id="demo-player-title" className={styles.playerTitle}>
            {demoPageCopy.playerTitle}
          </h3>
          <p className={styles.progress}>{demoProgressLabel(activeMethod, frame)}</p>
          <ol className={styles.stages} aria-label="Example stages">
            {stages.map((item) => (
              <li key={item.id} aria-current={currentStage === item.id ? "step" : undefined}>
                {item.label}
              </li>
            ))}
          </ol>
          {managedEnabled && activeMethod === "dedicated" ? (
            <aside className={styles.dedicatedNotes} aria-label="Dedicated business number notes">
              <p className={styles.dedicatedNotesTitle}>About this number</p>
              <ul>
                {demoDedicatedNotes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </aside>
          ) : null}
        </div>

        <div
          className={styles.stage}
          id={panelId}
          role={managedEnabled ? "tabpanel" : undefined}
          aria-labelledby={managedEnabled ? `${tabId}-${activeMethod}` : undefined}
        >
          <p id={statusId} className={styles.liveStatus} aria-live="polite" aria-atomic="true">
            {demoJourneyStatus(activeMethod, frame)}
          </p>

          {currentPreamble ? (
            <article className={styles.beat} aria-labelledby="demo-scene-title">
              <p className={styles.sceneKicker}>
                <SceneIcon size={18} aria-hidden="true" />
                What is happening
              </p>
              <h3 id="demo-scene-title" className={styles.sceneTitle}>
                {currentPreamble.title}
              </h3>
              <p className={styles.sceneBody}>{currentPreamble.body}</p>
              {onRing ? (
                <div className={styles.decisionRow} role="group" aria-label="Can you take the call?">
                  <button ref={answerRef} type="button" className={styles.decisionAnswer} onClick={chooseAnswer}>
                    <PhoneCall size={18} aria-hidden="true" />
                    {demoDecisionCopy.answer}
                  </button>
                  <button ref={busyRef} type="button" className={styles.decisionBusy} onClick={chooseBusy}>
                    <Headphones size={18} aria-hidden="true" />
                    {demoDecisionCopy.busy}
                  </button>
                </div>
              ) : null}
            </article>
          ) : null}

          {outcomeCopy ? (
            <article className={styles.beat} aria-labelledby="demo-scene-title">
              <p className={styles.sceneKicker}>
                {onAnswered ? <PhoneCall size={18} aria-hidden="true" /> : <Headphones size={18} aria-hidden="true" />}
                What is happening
              </p>
              <h3 id="demo-scene-title" className={styles.sceneTitle}>
                {outcomeCopy.title}
              </h3>
              <p className={styles.sceneBody}>{outcomeCopy.body}</p>
              {onAnswered ? (
                <button ref={exploreRef} type="button" className={styles.primaryControl} onClick={returnToRing}>
                  {demoDecisionCopy.exploreBusy}
                </button>
              ) : null}
            </article>
          ) : null}

          {conversationBeat ? (
            <article className={`${styles.beat} ${conversationBeat.speaker === "caller" ? styles.callerBeat : styles.telloyaBeat}`}>
              <p className={styles.speaker}>
                {conversationBeat.speaker === "telloya" ? "Telloya" : "Alex Rowan"}
                <span>{conversationBeat.speaker === "telloya" ? "AI receptionist in this example" : "Fictional caller"}</span>
              </p>
              <p className={styles.line}>{conversationBeat.text}</p>
            </article>
          ) : null}

          {onSummary ? (
            <article className={styles.summary} aria-labelledby="demo-summary-title">
              <p className={styles.sceneKicker}>For the business</p>
              <h3 id="demo-summary-title" ref={summaryRef} tabIndex={-1} className={styles.sceneTitle}>
                Lead summary for {demoLead.business}
              </h3>
              <p className={styles.summaryNote}>
                Fictional example for {demoLead.caller}. No visit is booked, and this summary has not been saved.
              </p>
              <dl className={styles.summaryList}>
                <div>
                  <dt>Service requested</dt>
                  <dd>{demoLead.serviceRequested}</dd>
                </div>
                <div>
                  <dt>Problem</dt>
                  <dd>{demoLead.problem}</dd>
                </div>
                <div>
                  <dt>Approximate location</dt>
                  <dd>{demoLead.approximateLocation}</dd>
                </div>
                <div>
                  <dt>Callback number</dt>
                  <dd>{demoLead.callbackNumberStatus}</dd>
                </div>
                <div>
                  <dt>Preferred callback window</dt>
                  <dd>{demoLead.preferredCallbackWindow}</dd>
                </div>
              </dl>
            </article>
          ) : null}

          <div className={styles.controls} role="group" aria-label="Sample controls" aria-describedby={statusId}>
            {canAdvance ? (
            <button
              ref={nextRef}
              type="button"
              className={styles.primaryControl}
              onClick={advance}
            >
              {primaryLabel}
            </button>
            ) : null}
            <button type="button" className={styles.secondaryControl} onClick={retreat} disabled={atStart}>
              {demoDecisionCopy.previousStep}
            </button>
            <button type="button" className={styles.secondaryControl} onClick={replay} disabled={atStart}>
              {demoDecisionCopy.replay}
            </button>
            {onAnswered ? null : (
              <button type="button" className={styles.secondaryControl} onClick={showSummary} disabled={onSummary}>
                {demoDecisionCopy.viewSummary}
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
