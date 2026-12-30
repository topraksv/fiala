import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";

import { readDeadLetters } from "../sync/dead-letters";
import { useSyncStatus } from "../sync/status";

/** How many records the server refused, for the row that opens them: read as the page is shown, and as a sync ends. */
export function useWaitingRecords(): number {
  const { state } = useSyncStatus();
  const [count, setCount] = useState(0);
  useFocusEffect(
    useCallback(() => {
      if (state !== "syncing") void readDeadLetters().then((letters) => setCount(letters.length), () => {});
    }, [state]),
  );
  return count;
}
