export function formatChannelExtent(extent) {
    if (!extent || !Number.isFinite(extent.minimum) || !Number.isFinite(extent.maximum)) {
        return null;
    }
    const format = (value) => value.toLocaleString(undefined, { maximumFractionDigits: 3 });
    return `${format(extent.minimum)} – ${format(extent.maximum)}`;
}
