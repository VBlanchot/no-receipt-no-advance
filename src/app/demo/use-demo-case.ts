"use client";

import { useState } from "react";

import { type ApiRequest, askApi } from "@/app/api-client";
import { type CaseJson, type CaseStep, resetRequest } from "@/app/demo/demo-api";

/** Everything the page can ask: opening the case, then its steps, or emptying the demo data. */
export type DemoAction = "submit" | CaseStep | "reset";

interface DemoState {
  /** The key of the demo invoice being walked through. */
  readonly picked: string | null;
  /** The case as the API last answered it. Null until the invoice is submitted. */
  readonly view: CaseJson | null;
  readonly busy: DemoAction | null;
  /** The last thing the API refused, and its reason as the API words it. */
  readonly refusal: { readonly action: DemoAction; readonly message: string } | null;
}

export interface Demo extends DemoState {
  pick(demoCase: string): void;
  send(action: DemoAction, request: ApiRequest): void;
  /** Forgets every case and registered invoice, so each demo invoice can be submitted again. */
  resetData(): void;
}

const NOTHING_PICKED: DemoState = { picked: null, view: null, busy: null, refusal: null };

/**
 * The state of the walkthrough. It holds what the API answered and nothing derived from it: the
 * page never moves a case forward by itself, so what is on screen is what the server decided.
 */
export function useDemoCase(token: string): Demo {
  const [state, setState] = useState(NOTHING_PICKED);

  const settle = async (action: DemoAction, request: ApiRequest) => {
    const answer = await askApi<CaseJson>({ fetchImpl: fetch, token }, request);
    setState((current) =>
      answer.ok
        ? { ...current, busy: null, view: answer.answer }
        : { ...current, busy: null, refusal: { action, message: answer.message } },
    );
  };

  // The case on screen no longer exists once the data is emptied, so the page starts over.
  const clear = async () => {
    const answer = await askApi<unknown>({ fetchImpl: fetch, token }, resetRequest());
    setState((current) =>
      answer.ok
        ? NOTHING_PICKED
        : { ...current, busy: null, refusal: { action: "reset", message: answer.message } },
    );
  };

  return {
    ...state,
    pick: (demoCase) => setState({ ...NOTHING_PICKED, picked: demoCase }),
    send: (action, request) => {
      setState((current) => ({ ...current, busy: action, refusal: null }));
      void settle(action, request);
    },
    resetData: () => {
      setState((current) => ({ ...current, busy: "reset", refusal: null }));
      void clear();
    },
  };
}
