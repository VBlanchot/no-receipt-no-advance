"use client";

import { useState } from "react";

import { type ApiRequest, askApi } from "@/app/api-client";
import { type Verification, verifyRequest } from "@/app/verify/verify-api";

interface VerificationState {
  readonly busy: boolean;
  /** Why nothing was verified: a text that is not JSON, or the refusal of the API as it words it. */
  readonly refusal: string | null;
  readonly verification: Verification | null;
}

export interface Verifier extends VerificationState {
  verify(receiptText: string, txid: string): void;
  /** Forgets the last answer: it was about a receipt that is no longer the one on the page. */
  clear(): void;
}

const NOTHING_ASKED: VerificationState = { busy: false, refusal: null, verification: null };

/**
 * Holds what the API answered and nothing derived from it. Every new question first forgets the
 * last answer, so a verdict is never read next to a receipt it was not given for.
 */
export function useVerification(token: string): Verifier {
  const [state, setState] = useState(NOTHING_ASKED);

  const settle = async (request: ApiRequest) => {
    const answer = await askApi<Verification>({ fetchImpl: fetch, token }, request);
    setState(
      answer.ok
        ? { ...NOTHING_ASKED, verification: answer.answer }
        : { ...NOTHING_ASKED, refusal: `Refused by the API: ${answer.message}` },
    );
  };

  return {
    ...state,
    clear: () => setState(NOTHING_ASKED),
    verify: (receiptText, txid) => {
      const request = verifyRequest(receiptText, txid);
      if (request === null) {
        setState({ ...NOTHING_ASKED, refusal: "This is not JSON: nothing was sent." });
        return;
      }
      setState({ ...NOTHING_ASKED, busy: true });
      void settle(request);
    },
  };
}
