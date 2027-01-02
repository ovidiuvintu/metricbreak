import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DomainPresentationProvider } from "../../presentation/DomainPresentationProvider";
import { DOMAIN_STORAGE_KEY, type EngineeringDomain } from "../../presentation/domainPresentation";
import { RecordingDebuggerDashboard } from "./RecordingDebuggerDashboard";

function renderOverview(domain: EngineeringDomain, busy = false) {
    localStorage.setItem(DOMAIN_STORAGE_KEY, domain);
    const onLoadMustangDemo = vi.fn();
    const onTrySample = vi.fn();
    render(
        <DomainPresentationProvider>
            <RecordingDebuggerDashboard
                session={null}
                channelCount={0}
                breakpoints={[]}
                compositeBreakpoints={[]}
                onTrySample={onTrySample}
                onLoadMustangDemo={onLoadMustangDemo}
                onQuickOpenFile={vi.fn()}
                onImport={vi.fn()}
                onOpenTriage={vi.fn()}
                onResumeDebugging={vi.fn()}
                onManageBreakpoints={vi.fn()}
                onOpenInvestigations={vi.fn()}
                onGoToSample={vi.fn()}
                quickOpenBusy={busy}
            />
        </DomainPresentationProvider>,
    );
    return { onLoadMustangDemo, onTrySample };
}

afterEach(() => localStorage.removeItem(DOMAIN_STORAGE_KEY));

describe("Mustang Draw launcher", () => {
    it("offers the demo from the fracturing overview without replacing the existing sample action", async () => {
        const user = userEvent.setup();
        const actions = renderOverview("frac");
        await user.click(screen.getByRole("button", { name: "Load 4-well Permian demo pad" }));
        expect(actions.onLoadMustangDemo).toHaveBeenCalledOnce();
        await user.click(screen.getByRole("button", { name: "Try the sample" }));
        expect(actions.onTrySample).toHaveBeenCalledOnce();
    });

    it("does not expose the fracturing demo in general mode", () => {
        renderOverview("general");
        expect(screen.queryByRole("button", { name: "Load 4-well Permian demo pad" })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Try the sample" })).toBeVisible();
    });

    it("disables the demo while an import is in progress", () => {
        const actions = renderOverview("frac", true);
        const button = screen.getByRole("button", { name: "Load 4-well Permian demo pad" });
        expect(button).toBeDisabled();
        fireEvent.click(button);
        expect(actions.onLoadMustangDemo).not.toHaveBeenCalled();
    });
});
