import { fileKey } from "./triageReview";
export function rankBestNext(files, reviews) {
    return [...files].sort((left, right) => {
        const leftPriority = priorityRank(reviews[fileKey(left)]?.priority ?? "None");
        const rightPriority = priorityRank(reviews[fileKey(right)]?.priority ?? "None");
        if (rightPriority !== leftPriority) {
            return rightPriority - leftPriority;
        }
        const leftMatches = left.matchedRuleCount ?? 0;
        const rightMatches = right.matchedRuleCount ?? 0;
        if (rightMatches !== leftMatches) {
            return rightMatches - leftMatches;
        }
        const leftFresh = left.isStale === true ? 0 : 1;
        const rightFresh = right.isStale === true ? 0 : 1;
        if (rightFresh !== leftFresh) {
            return rightFresh - leftFresh;
        }
        return left.fileName.localeCompare(right.fileName, undefined, { sensitivity: "base" });
    });
}
function priorityRank(priority) {
    if (priority === "High")
        return 3;
    if (priority === "Medium")
        return 2;
    if (priority === "Low")
        return 1;
    return 0;
}
