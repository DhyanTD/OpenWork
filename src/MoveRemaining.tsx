import { useRef, useState } from "react";
import { CalendarClock } from "lucide-react";
import { call, instant, localInput } from "./api";
import { Dialog, Form } from "./components";
import { DateTimeField } from "./TimePicker";
import type { Preview } from "./contracts";

export function MoveRemainingButton({
  title,
  open,
}: {
  title: string;
  open: () => void;
}) {
  return (
    <button
      type="button"
      className="icon-button planned-timer-toggle move-remaining"
      title="Move remaining time"
      aria-label={`Move remaining time for ${title}`}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        open();
      }}
    >
      <CalendarClock size={13} aria-hidden="true" />
    </button>
  );
}

export function MoveRemainingForm({
  source,
  timezone,
  close,
  propose,
}: {
  source: { id: string; title: string; end: number };
  timezone: string;
  close: () => void;
  propose: (preview: Preview) => void;
}) {
  const [start, setStart] = useState(() =>
    localInput(
      Math.ceil(Math.max(source.end, Date.now() + 1) / 60_000) * 60_000,
      timezone,
    ),
  );
  const cancelled = useRef(false);
  return (
    <Dialog
      title="Move remaining time"
      close={() => {
        cancelled.current = true;
        close();
      }}
    >
      <Form
        label="Preview move"
        submit={async () => {
          const reply = await call({
            kind: "preview_timeline",
            edit: {
              kind: "move_remaining",
              reservation_id: source.id,
              start: await instant(start),
              remainder_id: crypto.randomUUID(),
            },
          });
          if (reply.preview && !cancelled.current) propose(reply.preview);
        }}
      >
        <p>{source.title}</p>
        <DateTimeField
          title={`Move to · ${timezone}`}
          name="Start"
          required
          value={start}
          onChange={setStart}
        />
      </Form>
    </Dialog>
  );
}
