export function timelineIsEmpty(timeline) {
    if (!timeline)
        return true;
    return timeline.events.length === 0 && timeline.stages.length === 0;
}
export function timelineEntryKey(entry) {
    return `${entry.sampleSequence}:${entry.name}`;
}
/** Latest entry whose sample is at or before the cursor. */
export function timelineEntryAt(entries, sequence) {
    if (sequence == null)
        return null;
    let active = null;
    for (const entry of entries) {
        if (entry.sampleSequence > sequence)
            continue;
        if (!active || entry.sampleSequence >= active.sampleSequence) {
            active = entry;
        }
    }
    return active;
}
/** Events from this stage's sample until the next stage starts. */
export function eventsInStage(events, stages, stage) {
    const ordered = [...stages].sort((a, b) => a.sampleSequence - b.sampleSequence);
    const index = ordered.findIndex((item) => timelineEntryKey(item) === timelineEntryKey(stage));
    if (index < 0)
        return [];
    const end = ordered[index + 1]?.sampleSequence ?? Number.POSITIVE_INFINITY;
    return events.filter((event) => event.sampleSequence >= stage.sampleSequence && event.sampleSequence < end);
}
