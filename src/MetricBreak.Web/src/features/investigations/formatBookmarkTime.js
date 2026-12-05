export function formatBookmarkTime(timestampNanoseconds, origin = "Unix") {
    const nanoseconds = BigInt(Math.trunc(timestampNanoseconds));
    if (origin === "Elapsed") {
        const negative = nanoseconds < 0n;
        const magnitude = negative ? -nanoseconds : nanoseconds;
        const seconds = magnitude / 1000000000n;
        const fraction = (magnitude % 1000000000n)
            .toString()
            .padStart(9, "0")
            .replace(/0+$/, "");
        const body = fraction.length === 0
            ? seconds.toString()
            : `${seconds}.${fraction}`;
        return `${negative ? "-" : ""}${body} s`;
    }
    const milliseconds = nanoseconds / 1000000n;
    const date = new Date(Number(milliseconds));
    return Number.isNaN(date.getTime())
        ? String(timestampNanoseconds)
        : date.toISOString();
}
