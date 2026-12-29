import { expect, test } from "@playwright/test";
import { openAdvancedSample } from "./helpers/advancedSample.mjs";

test("advanced sample creates a new project, replays hidden-channel rules, saves evidence and supports triage", async ({ page, request }, testInfo) => {
    test.setTimeout(180_000);

    // Keep the sample project isolated from other browser tests and any real projects.
    const opened = await request.get("/api/projects/open");
    expect(opened.ok()).toBe(true);

    for (const project of await opened.json() as { projectId: string }[]) {
        expect((await request.post(`/api/projects/${project.projectId}/close`)).ok()).toBe(true);
    }

    expect((await request.put("/api/projects/location", {
        data: { folder: testInfo.outputPath("workspace") },
    })).ok()).toBe(true);

    await page.goto("/");

    await expect(page.getByRole("button", {
        name: "Try the sample",
        exact: true,
    })).toBeVisible();

    await openAdvancedSample(page, "stage-forensics");

    await expect(page.getByText("Current sample: 0")).toBeVisible({
        timeout: 120_000,
    });

    const projects = await request.get("/api/projects/open");
    expect(projects.ok()).toBe(true);

    const project = (await projects.json() as {
        projectId: string;
        projectName: string;
    }[]).find(item => item.projectName === "Stage Forensics");

    expect(project).toBeDefined();

    const listing = await request.get(
        `/api/projects/${project!.projectId}/investigations`,
    );

    expect(listing.ok()).toBe(true);

    const { investigations } = await listing.json() as {
        investigations: {
            investigationId: string;
            recordingName: string;
        }[];
    };

    expect(investigations).toHaveLength(5);

    // Resolve investigation titles from saved documents.
    const documents = await Promise.all(
        investigations.map(async ({ investigationId }) => {
            const response = await request.get(
                `/api/investigations/${investigationId}?projectId=${project!.projectId}`,
            );

            expect(
                response.ok(),
                `Could not load investigation ${investigationId}`,
            ).toBe(true);

            return response.json();
        }),
    );

    expect(documents.map(document => document.metadata?.name).sort()).toEqual([
        "Stage 13 — Reference treatment",
        "Stage 14 — Completed example",
        "Stage 14 — Investigate process disturbances",
        "Stage 15 — Investigate sensor integrity",
        "Stage 16 — Investigate recording integrity",
    ].sort());

    const exerciseDocument = documents.find(
        document =>
            document.metadata?.name ===
            "Stage 14 — Investigate process disturbances",
    );

    const completedDocument = documents.find(
        document =>
            document.metadata?.name === "Stage 14 — Completed example",
    );

    expect(exerciseDocument).toBeDefined();
    expect(completedDocument).toBeDefined();

    // Verify breakpoints can reference hidden channels.
    expect(exerciseDocument.uiState.selectedChannelNames)
        .not.toContain("Suction_Pressure_psi");

    expect(exerciseDocument.breakpoints).toContainEqual(
        expect.objectContaining({
            conditions: expect.arrayContaining([
                expect.objectContaining({
                    channelName: "Suction_Pressure_psi",
                }),
            ]),
        }),
    );

    expect(exerciseDocument.recording.calculatedChannels).toHaveLength(4);

    // Verify deterministic replay navigation.
    await page.getByRole("button", {
        name: "Find next hit",
        exact: true,
    }).click();

    await expect(page.getByText("Current sample: 2,400")).toBeVisible({
        timeout: 30_000,
    });

    await page.getByRole("button", {
        name: "Step backward",
        exact: true,
    }).click();

    await expect(page.getByText("Current sample: 2,399")).toBeVisible();

    // Verify the completed investigation and report.
    expect(completedDocument.session.sequenceNumber).toBe(7240);

    expect(
        completedDocument.bookmarks
            .map((bookmark: { sampleSequence: number }) => bookmark.sampleSequence)
            .sort((a: number, b: number) => a - b),
    ).toEqual([2400, 3600, 7200, 7240, 7320]);

    const report = await request.get(
        `/api/investigations/${completedDocument.investigationId}/report.html?projectId=${project!.projectId}`,
    );

    expect(report.ok()).toBe(true);
    expect(await report.text()).toContain(
        "Illustrative pressure limit reached",
    );

    // Navigate from the replay debugger to the investigation explorer.
    await page.getByRole("button", {
        name: "Investigations",
        exact: true,
    }).click();

    await expect(page.getByRole("navigation", {
        name: "Investigation explorer",
    })).toBeVisible();

    const projectTree = page.getByRole("region", {
        name: "Stage Forensics",
        exact: true,
    });

    await expect(projectTree).toBeVisible();

    // Expand the project only if necessary.
    const projectToggle = projectTree.getByRole("button", {
        name: /^Stage Forensics \(/,
    });

    await expect(projectToggle).toBeVisible();

    if (await projectToggle.getAttribute("aria-expanded") === "false") {
        await projectToggle.click();
    }

    // Stage 14 remains the active session.
    // Stage 16 charts must resolve channels from their own recording.
    const stage16 = projectTree.getByRole("button", {
        name: "Stage 16 — Investigate recording integrity",
        exact: true,
    }).locator("xpath=ancestor::li[1]");

    await expect(stage16).toBeVisible();

    const stage16Toggle = stage16.getByRole("button", {
        name: /^(Expand|Collapse) investigation$/,
    });

    if (await stage16Toggle.getAttribute("aria-expanded") === "false") {
        await stage16Toggle.click();
    }

    await stage16.getByRole("button", {
        name: "Charts",
        exact: true,
    }).click();

    for (const channel of [
        "Treating_Pressure_psi",
        "Slurry_Rate_bpm",
    ]) {
        await stage16.getByRole("button", {
            name: new RegExp(`^${channel}(?:\\s|$)`),
        }).click();

        await expect(page.getByRole("heading", {
            name: channel,
            exact: true,
        })).toBeVisible({
            timeout: 30_000,
        });

        await expect(page.getByText(
            "Full recording · 10,785 samples",
            { exact: true },
        )).toBeVisible();

        await expect(
            page.locator("canvas:visible").first(),
        ).toBeVisible();

        await expect(page.getByText(
            "The selected channel is no longer available.",
        )).toHaveCount(0);
    }

    // Verify multi-recording triage.
    await page.getByRole("button", {
        name: "Triage",
        exact: true,
    }).click();

    await page.getByRole("button", {
        name: "Add Stage Forensics recordings",
        exact: true,
    }).click();

    await expect(page.getByRole("button", {
        name: "stage-16-gaps.csv, matched",
        exact: true,
    })).toBeVisible({
        timeout: 90_000,
    });

    await expect(page.getByRole("button", {
        name: "stage-13-reference.csv, no match",
        exact: true,
    })).toBeVisible();
});
