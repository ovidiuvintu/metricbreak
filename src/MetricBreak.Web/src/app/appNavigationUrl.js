const validSections = [
    "dashboard",
    "triage",
    "recordings",
    "investigations",
    "analysis",
    "projects",
    "settings",
];
export function readAppUrlState() {
    const params = new URLSearchParams(window.location.search);
    const sectionParam = params.get("section");
    const section = validSections.includes(sectionParam)
        ? sectionParam
        : undefined;
    return {
        section,
        investigationId: params.get("investigationId"),
        projectId: params.get("projectId"),
    };
}
export function writeAppUrlState(state) {
    const params = new URLSearchParams();
    if (state.section && state.section !== "dashboard") {
        params.set("section", state.section);
    }
    const investigationId = state.investigationId?.trim();
    if (investigationId) {
        params.set("investigationId", investigationId);
    }
    const projectId = state.projectId?.trim();
    if (projectId) {
        params.set("projectId", projectId);
    }
    const query = params.toString();
    const nextUrl = query
        ? `${window.location.pathname}?${query}`
        : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
}
