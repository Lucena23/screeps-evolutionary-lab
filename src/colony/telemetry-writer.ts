import type {
  AksurimMemoryState,
  ColonySnapshotPayload,
  TelemetryEventKind,
  TelemetryEventsEnvelope,
} from "../policy/types.js";
import { logTelemetryToConsole } from "./console-logger.js";

const SNAPSHOT_SEGMENT_ID = 0;
const EVENTS_SEGMENT_ID = 1;
const COMMAND_SEGMENT_ID = 2;
const MAX_BUFFERED_EVENTS = 180;
const MAX_SEGMENT_BYTES = 90_000;

export function activateTelemetrySegments(): void {
  RawMemory.setActiveSegments([
    SNAPSHOT_SEGMENT_ID,
    EVENTS_SEGMENT_ID,
    COMMAND_SEGMENT_ID,
  ]);
}

export function recordTelemetryEvent(
  state: AksurimMemoryState,
  room: string,
  kind: TelemetryEventKind,
  payload: Record<string, unknown>,
): void {
  state.lastSeq += 1;
  state.eventsBuffer.push({
    seq: state.lastSeq,
    tick: Game.time,
    room,
    kind,
    payload,
  });

  if (state.eventsBuffer.length > MAX_BUFFERED_EVENTS) {
    state.eventsBuffer.splice(0, state.eventsBuffer.length - MAX_BUFFERED_EVENTS);
  }

  logTelemetryToConsole(room, kind, payload);
}

export function flushTelemetrySnapshot(
  state: AksurimMemoryState,
  snapshot: ColonySnapshotPayload,
): void {
  const serialized = JSON.stringify(snapshot);
  if (serialized.length <= MAX_SEGMENT_BYTES) {
    RawMemory.segments[SNAPSHOT_SEGMENT_ID] = serialized;
    state.lastSnapshotTick = Game.time;
  }
}

export function flushTelemetryEvents(state: AksurimMemoryState): void {
  const envelope: TelemetryEventsEnvelope = {
    schemaVersion: 1,
    streamEpoch: state.streamEpoch,
    lastSeq: state.lastSeq,
    updatedTick: Game.time,
    events: state.eventsBuffer,
  };

  let serialized = JSON.stringify(envelope);
  while (serialized.length > MAX_SEGMENT_BYTES && state.eventsBuffer.length > 10) {
    state.eventsBuffer.shift();
    serialized = JSON.stringify({
      ...envelope,
      events: state.eventsBuffer,
    });
  }

  RawMemory.segments[EVENTS_SEGMENT_ID] = serialized;
}
