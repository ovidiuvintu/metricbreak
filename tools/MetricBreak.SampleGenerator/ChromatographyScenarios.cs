namespace MetricBreak.SampleGenerator;

internal static class ChromatographyScenarios
{
    private const uint Seed = 2542026;
    private const int RunTicks = 4500; // 15 minutes at 5 Hz
    private const string Uv = "UV_254_mAU";
    private const string Pressure = "Column_Pressure_bar";
    private const string Flow = "Pump_Flow_mL_min";
    private const string Temperature = "Column_Temperature_degC";
    private const string Solvent = "Solvent_B_pct";

    private static readonly string[] Channels =
    [
        Uv, "UV_280_mAU", Pressure, Flow, "Pump_Flow_Setpoint_mL_min",
        "Solvent_A_pct", Solvent, Temperature, "Column_Temperature_Setpoint_degC"
    ];

    private static readonly string[] Units = ["mAU", "mAU", "bar", "mL/min", "mL/min", "pct", "pct", "degC", "degC"];

    public static IEnumerable<Scenario> All()
    {
        yield return Create("hplc-reference", "Two identical planned gradient cycles with independent measurement noise.");
        yield return Create("hplc-instrument-faults", "Matched reference with separate pressure, flow, absorbance and temperature faults.", faults: true);
        yield return Create("hplc-repeated-injections", "Four gradient cycles; later peaks are deliberately shifted.", runs: 4, drift: true);
    }

    private static Scenario Create(string id, string description, int runs = 2, bool faults = false, bool drift = false)
    {
        List<Annotation> timeline = [];
        for (int run = 0; run < runs; run++)
        {
            int start = run * RunTicks;
            string prefix = $"Run {run + 1} - ";
            timeline.AddRange([
                new(start, "Stage", prefix + "Equilibration", "10 percent B."),
                new(start + 300, "Event", prefix + "Sample injection", "Synthetic injection."),
                new(start + 450, "Stage", prefix + "Linear gradient", "B ramps from 10 to 75 percent."),
                new(start + 2550, "Stage", prefix + "Wash", "75 percent B."),
                new(start + 3150, "Stage", prefix + "Return gradient", "B returns to 10 percent."),
                new(start + 3300, "Stage", prefix + "Re-equilibration", "Initial composition restored."),
                new(start + RunTicks - 1, "Event", prefix + "Run complete", "End of injection cycle.")
            ]);
        }
        List<InjectedEvent> events = [];
        if (faults)
        {
            events.Add(new("HPLC-01", "PressureSpike", 1000, 1005, [Pressure], "Pressure jumps to 275 bar.", "High column pressure", 1000));
            events.Add(new("HPLC-02", "FlowDrop", 1800, 1860, [Flow, Pressure], "Flow falls to 0.65 mL/min.", "Low pump flow", 1800));
            events.Add(new("HPLC-03", "Flatline", 2200, 2300, [Uv], "Detector holds the preceding reading during the falling edge of a peak."));
            events.Add(new("HPLC-04", "TemperatureExcursion", 6000, 6150, [Temperature], "Column temperature held at 38 C.", "Temperature excursion", 6000));
            events.Add(new("HPLC-05", "CompositionFault", 7000, 7120, [Solvent, "Solvent_A_pct"], "Unexpected 95 percent B.", "Unexpected solvent composition", 7000));
            events.Add(new("HPLC-06", "ChannelDropout", 8300, 8310, ["UV_280_mAU"], "Ten absent detector readings."));
        }
        if (drift)
        {
            for (int run = 2; run < runs; run++)
                events.Add(new($"HPLC-DRIFT-{run + 1}", "RetentionShift", run * RunTicks + 600,
                    run * RunTicks + 2600, [Uv, "UV_280_mAU"],
                    $"All synthetic peaks are shifted by {(run - 1) * 6} seconds relative to the programmed injection."));
        }

        SampleRow Row(int tick)
        {
            int run = tick / RunTicks;
            int phase = tick % RunTicks;
            int shift = drift && run >= 2 ? (run - 1) * 30 : 0;
            decimal solventB = phase switch
            {
                < 450 => 10,
                < 2550 => 10 + 65m * (phase - 450) / 2100,
                < 3150 => 75,
                < 3300 => 75 - 65m * (phase - 3150) / 150,
                _ => 10
            };
            decimal peak1 = Signal.Peak(phase, 850 + shift, 170, 110);
            decimal peak2 = Signal.Peak(phase, 1450 + shift, 200, 180);
            decimal peak3 = Signal.Peak(phase, 2150 + shift, 240, 140);
            decimal uv = 1.2m + peak1 + peak2 + peak3 + Signal.Noise(Seed, tick, 0, 12) / 100m;
            decimal? uv280 = 0.8m + peak1 * 0.55m + peak2 * 0.72m + peak3 * 0.40m + Signal.Noise(Seed, tick, 1, 10) / 100m;
            decimal flow = 1 + Signal.Noise(Seed, tick, 3, 4) / 1000m;
            decimal pressure = 166 + (solventB - 10) * 0.5m + Signal.Noise(Seed, tick, 2, 8) / 10m;
            decimal temperature = 35 + Signal.Noise(Seed, tick, 7, 15) / 1000m;

            if (faults)
            {
                if (Signal.Between(tick, 1000, 1005)) pressure = 275;
                if (Signal.Between(tick, 1800, 1860)) { flow = 0.65m; pressure *= 0.72m; }
                if (Signal.Between(tick, 2200, 2300))
                    uv = 1.2m + Signal.Peak(2199, 2150, 240, 140) + Signal.Noise(Seed, 2199, 0, 12) / 100m;
                if (Signal.Between(tick, 6000, 6150)) temperature = 38;
                if (Signal.Between(tick, 7000, 7120)) solventB = 95;
                if (Signal.Between(tick, 8300, 8310)) uv280 = null;
            }
            solventB = Math.Round(solventB, 3, MidpointRounding.AwayFromZero);
            return new(tick, [uv, uv280, pressure, flow, 1, 100 - solventB, solventB, temperature, 35]);
        }

        ImportPreset preset = new(1, id, [new("Flow_Deviation_mL_min", "mL/min", "Subtract", Flow, "Pump_Flow_Setpoint_mL_min", 1)],
            [
                new("High column pressure", "Warning", [new(Pressure, "GreaterThan", 250)]),
                new("Low pump flow", "Warning", [new(Flow, "LessThan", 0.8m)]),
                new("Temperature excursion", "Warning", [new(Temperature, "GreaterThan", 36)]),
                new("Unexpected solvent composition", "Warning", [new(Solvent, "GreaterThan", 80)])
            ],
            [
                new(Pressure, "Sensitive", ["Spike", "StepChange"]),
                new(Flow, "Balanced", ["StepChange"]),
                new(Uv, "Balanced", ["Flatline"]),
                new("UV_280_mAU", "Sensitive", ["Dropout"])
            ]);

        return new(id, "chromatography", description, RunTicks * runs, 200, Seed, Channels, Units, Row,
            timeline.ToArray(), events.ToArray(), preset);
    }
}
