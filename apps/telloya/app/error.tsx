"use client"

import Link from "next/link"

export default function TelloyaError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="bg-[var(--paper)] py-24 md:py-32">
      <div className="container">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-base font-semibold text-[var(--green)]">Something went wrong</p>
          <h1 className="mt-4 text-4xl font-bold tracking-tight text-[var(--ink)] sm:text-5xl">
            We couldn’t load this page
          </h1>
          <p className="mt-6 text-lg leading-7 text-[var(--muted)]">
            Please try again. If the problem continues, come back shortly or use another page from the menu.
          </p>
          <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => reset()}
              className="button-primary inline-flex rounded-full bg-[var(--green)] px-6 py-3 text-sm font-bold text-white"
            >
              Try again
            </button>
            <Link
              href="/"
              className="button-secondary inline-flex rounded-full px-6 py-3 text-sm font-bold"
            >
              Back home
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
