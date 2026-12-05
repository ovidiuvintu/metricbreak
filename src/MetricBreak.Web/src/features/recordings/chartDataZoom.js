/** Whether a sequence lies in the current inside-dataZoom window (not just the page). */
export function sequenceInZoomedViewport(sequence, visibleMin, visibleMax, epsilon = 0.001) {
    return sequence >= visibleMin - epsilon && sequence <= visibleMax + epsilon;
}
const MIN_ZOOM_SPAN_PERCENT = 1.5;
function pageBounds(pageStart, pageEnd) {
    const fullMin = pageStart;
    const fullMax = Math.max(pageStart + 1, pageEnd - 1);
    const fullWidth = Math.max(0.001, fullMax - fullMin);
    return { fullMin, fullMax, fullWidth };
}
/** Pixel span of the x-axis line and the sequence range it currently shows. */
export function readChartPlotFrame(chart, pageStart, pageEnd) {
    const viewport = readSequenceViewport(chart, pageStart, pageEnd);
    if (!viewport || viewport.visibleWidth <= 0)
        return null;
    // getModel is public at runtime and private on the published type.
    const model = chart.getModel();
    const rect = model.getComponent("grid", 0)?.coordinateSystem?.getRect();
    if (!rect || !(rect.width > 1) || !Number.isFinite(rect.x) || !Number.isFinite(rect.y)) {
        return null;
    }
    return {
        left: rect.x,
        width: rect.width,
        axisTop: rect.y + rect.height,
        min: viewport.visibleMin,
        max: viewport.visibleMax,
    };
}
export function readSequenceViewport(chart, pageStart, pageEnd) {
    if (chart.isDisposed())
        return null;
    let option;
    try {
        option = chart.getOption();
    }
    catch {
        return null;
    }
    if (!option)
        return null;
    const zoom = option.dataZoom?.[0];
    const { fullMin, fullMax, fullWidth } = pageBounds(pageStart, pageEnd);
    const startPercent = Math.max(0, Math.min(100, Number(zoom?.start ?? 0)));
    const endPercent = Math.max(startPercent, Math.min(100, Number(zoom?.end ?? 100)));
    const visibleMin = fullMin + fullWidth * startPercent / 100;
    const visibleMax = fullMin + fullWidth * endPercent / 100;
    return {
        pageStart,
        pageEnd,
        startPercent,
        endPercent,
        fullMin,
        fullMax,
        visibleMin,
        visibleMax,
        visibleWidth: Math.max(0, visibleMax - visibleMin),
    };
}
export function applyViewportPercents(chart, startPercent, endPercent, dataZoomIndex = 0) {
    if (chart.isDisposed())
        return;
    const start = Math.max(0, Math.min(100, startPercent));
    const end = Math.max(start, Math.min(100, endPercent));
    chart.dispatchAction({
        type: "dataZoom",
        dataZoomIndex,
        start,
        end,
    });
}
export function resetViewport(chart, dataZoomIndex = 0) {
    applyViewportPercents(chart, 0, 100, dataZoomIndex);
}
export function sequencesToViewportPercents(pageStart, pageEnd, minSequence, maxSequence) {
    const { fullMin, fullMax, fullWidth } = pageBounds(pageStart, pageEnd);
    if (maxSequence < minSequence) {
        [minSequence, maxSequence] = [maxSequence, minSequence];
    }
    const left = Math.max(fullMin, Math.min(fullMax, minSequence));
    const right = Math.max(fullMin, Math.min(fullMax, maxSequence));
    let startPercent = ((left - fullMin) / fullWidth) * 100;
    let endPercent = ((right - fullMin) / fullWidth) * 100;
    if (endPercent - startPercent < MIN_ZOOM_SPAN_PERCENT) {
        const mid = (left + right) / 2;
        const halfSpan = (MIN_ZOOM_SPAN_PERCENT / 100) * fullWidth / 2;
        const spanMin = Math.max(fullMin, mid - halfSpan);
        const spanMax = Math.min(fullMax, mid + halfSpan);
        startPercent = ((spanMin - fullMin) / fullWidth) * 100;
        endPercent = ((spanMax - fullMin) / fullWidth) * 100;
    }
    return {
        startPercent: Math.max(0, Math.min(100, startPercent)),
        endPercent: Math.max(0, Math.min(100, endPercent)),
    };
}
export function zoomViewportByFactor(chart, pageStart, pageEnd, factor) {
    const viewport = readSequenceViewport(chart, pageStart, pageEnd);
    if (!viewport || viewport.visibleWidth <= 0)
        return;
    const { fullMin, fullWidth } = pageBounds(pageStart, pageEnd);
    const midpoint = (viewport.visibleMin + viewport.visibleMax) / 2;
    let nextWidth = viewport.visibleWidth * factor;
    const minWidth = (MIN_ZOOM_SPAN_PERCENT / 100) * fullWidth;
    const maxWidth = fullWidth;
    nextWidth = Math.max(minWidth, Math.min(maxWidth, nextWidth));
    let nextMin = midpoint - nextWidth / 2;
    let nextMax = midpoint + nextWidth / 2;
    if (nextMin < viewport.fullMin) {
        nextMin = viewport.fullMin;
        nextMax = Math.min(viewport.fullMax, nextMin + nextWidth);
    }
    if (nextMax > viewport.fullMax) {
        nextMax = viewport.fullMax;
        nextMin = Math.max(viewport.fullMin, nextMax - nextWidth);
    }
    const startPercent = ((nextMin - fullMin) / fullWidth) * 100;
    const endPercent = ((nextMax - fullMin) / fullWidth) * 100;
    applyViewportPercents(chart, startPercent, endPercent);
}
export function zoomViewportAtAnchor(chart, pageStart, pageEnd, anchorSequence, factor) {
    const viewport = readSequenceViewport(chart, pageStart, pageEnd);
    if (!viewport || viewport.visibleWidth <= 0)
        return;
    const { fullMin, fullWidth } = pageBounds(pageStart, pageEnd);
    const anchor = Math.max(viewport.fullMin, Math.min(viewport.fullMax, anchorSequence));
    const relative = viewport.visibleWidth > 0
        ? (anchor - viewport.visibleMin) / viewport.visibleWidth
        : 0.5;
    let nextWidth = viewport.visibleWidth * factor;
    const minWidth = (MIN_ZOOM_SPAN_PERCENT / 100) * fullWidth;
    const maxWidth = fullWidth;
    nextWidth = Math.max(minWidth, Math.min(maxWidth, nextWidth));
    let nextMin = anchor - nextWidth * relative;
    let nextMax = nextMin + nextWidth;
    if (nextMin < viewport.fullMin) {
        nextMin = viewport.fullMin;
        nextMax = Math.min(viewport.fullMax, nextMin + nextWidth);
    }
    if (nextMax > viewport.fullMax) {
        nextMax = viewport.fullMax;
        nextMin = Math.max(viewport.fullMin, nextMax - nextWidth);
    }
    const startPercent = ((nextMin - fullMin) / fullWidth) * 100;
    const endPercent = ((nextMax - fullMin) / fullWidth) * 100;
    applyViewportPercents(chart, startPercent, endPercent);
}
export function zoomViewportToSequence(chart, pageStart, pageEnd, sequence, viewportFraction = 0.15) {
    const { fullMin, fullMax, fullWidth } = pageBounds(pageStart, pageEnd);
    const clamped = Math.max(fullMin, Math.min(fullMax, sequence));
    const span = Math.max(fullWidth * viewportFraction, (MIN_ZOOM_SPAN_PERCENT / 100) * fullWidth);
    let minSequence = clamped - span / 2;
    let maxSequence = clamped + span / 2;
    if (minSequence < fullMin) {
        minSequence = fullMin;
        maxSequence = Math.min(fullMax, minSequence + span);
    }
    if (maxSequence > fullMax) {
        maxSequence = fullMax;
        minSequence = Math.max(fullMin, maxSequence - span);
    }
    const percents = sequencesToViewportPercents(pageStart, pageEnd, minSequence, maxSequence);
    applyViewportPercents(chart, percents.startPercent, percents.endPercent);
}
