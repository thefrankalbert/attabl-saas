/**
 * Status callback for `channel.subscribe`: runs `onRejoin` when the channel
 * joins again after a gap (re-join by supabase-js, or first join after a
 * failure). Changes sent during the gap are lost, the caller has to read again.
 */
export function createRejoinListener(onRejoin: () => void) {
  let mayHaveMissed = false;
  return (status: string) => {
    if (status === 'SUBSCRIBED') {
      if (mayHaveMissed) onRejoin();
      mayHaveMissed = true;
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      mayHaveMissed = true;
    }
  };
}
