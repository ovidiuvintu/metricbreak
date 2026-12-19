import { useEffect, useRef } from "react";
import type { CreateSessionResponse } from "./recordingTypes";
import { releaseReplaySession } from "./sessionLifecycle";

/** A catalog/triage request can finish after its initiating view unmounts.
 * The view owns its candidate until it hands it to the recording workspace. */
export function useSessionHandoff() {
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; }, []);
  return () => {
    const request = ++generation.current;
    return (response: CreateSessionResponse, accept: (result: CreateSessionResponse) => void) => {
      if (request !== generation.current) {
        void releaseReplaySession(response.sessionId);
        return false;
      }
      accept(response);
      return true;
    };
  };
}
