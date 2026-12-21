namespace MetricBreak.SampleGenerator;

internal static class FracturingScenarios
{
    private const uint Seed = 142026;
    private const string Pressure = "Treating_Pressure_psi";
    private const string Rate = "Slurry_Rate_bpm";
    private const string Surface = "Proppant_Conc_ppg";
    private const string Bottomhole = "Bottomhole_Proppant_ppg";
    private const string Tub = "Blender_Tub_Level_pct";
    private const string Suction = "Suction_Pressure_psi";
    private const string Pumps = "Active_Pump_Count";
    private const string Temperature = "Wellhead_Temp_F";
    private const string PumpTripRule = "Pump trip";
    private const string CavitationRule = "Blender suction cavitation";
    private const string ScreenoutRule = "Screenout signature";
    private const string OverPressureRule = "Over-pressure demonstration limit";
    private const string SensorSpikeRule = "Extreme pressure reading";

    private static readonly string[] Channels =
    [
        Pressure, Rate, "Clean_Rate_bpm", Surface, Bottomhole, Tub, Suction, Pumps,
        "Friction_Reducer_gpt", Temperature, "Pump_Discharge_Pressure_psi", "Slurry_Rate_Target_bpm"
    ];

    private static readonly string[] Units = ["psi", "bbl/min", "bbl/min", "ppg", "ppg", "pct", "psi", "count", "gpt", "degF", "psi", "bbl/min"];

    public static IEnumerable<Scenario> All()
    {
        yield return Create("frac-clean", "Normal treatment with planned ramps and proppant stages.");
        yield return Create("frac-pump-trip", "Pump count falls with a correlated pressure and rate decrease.", pumpTrip: true);
        yield return Create("frac-screenout", "Sustained pressure rise and rate decline at high synthetic bottomhole concentration.", screenout: true);
        yield return Create("frac-cavitation", "Low blender level and suction with oscillating rate.", cavitation: true);
        yield return Create("frac-data-quality", "A pressure spike, channel freeze, missing values, row gap and duplicate timestamp.", dataQuality: true);
        yield return Create("frac-multiple-faults", "Three separate planted process disturbances with recovery between them.",
            cavitation: true, pumpTrip: true, screenout: true);
        yield return Create("frac-sensor-faults", "Isolated pressure spike, stuck temperature and missing suction readings.", sensorFaults: true);
        yield return Create("frac-recording-gaps", "Missing timestamp rows and a duplicate timestamp, without sensor faults.", recordingGaps: true);
        yield return Create("frac-extended", "Eight-hour normal treatment with a stretched operational schedule.", ticks: 28800);
    }

    private static Scenario Create(string id, string description, bool cavitation = false, bool pumpTrip = false,
        bool screenout = false, bool dataQuality = false, int ticks = 10800, bool sensorFaults = false, bool recordingGaps = false)
    {
        sensorFaults |= dataQuality;
        recordingGaps |= dataQuality;
        List<InjectedEvent> events = [];
        if (cavitation)
            events.Add(new("FRAC-01", "CavitationSignature", 2400, 2460, [Tub, Suction, Rate, Pressure],
                "Synthetic supply starvation signature; not a causal diagnosis.", CavitationRule, 2400));
        if (pumpTrip)
            events.Add(new("FRAC-02", "PumpTrip", 3600, 3720, [Pumps, Rate, Pressure],
                "Simulated reduction from 16 to 12 pumps, then recovery.", PumpTripRule, 3600));
        if (screenout)
        {
            events.Add(new("FRAC-03", "ScreenoutSignature", 7200, 7320, [Pressure, Rate, Bottomhole],
                "A sustained pressure rise with falling rate; screenout is a hypothesis.", ScreenoutRule, 7200));
            events.Add(new("FRAC-04", "OverPressure", 7240, 7320, [Pressure],
                "Synthetic pressure reaches the illustrative 9200 psi threshold.", OverPressureRule, 7240));
            events.Add(new("FRAC-05", "RateCut", 7320, 7350, [Rate, Pressure],
                "Planted rate cut and pressure decrease; subsequent recovery is illustrative."));
        }
        if (sensorFaults)
        {
            events.Add(new("DQ-01", "Spike", 1800, 1801, [Pressure], "Unphysical one-sample pressure reading.", SensorSpikeRule, 1800));
            events.Add(new("DQ-02", "Flatline", 3000, 3120, [Temperature], "Synthetic stuck temperature sensor."));
            events.Add(new("DQ-03", "ChannelDropout", 4000, 4030, [Suction], "Missing suction readings with other channels present."));
            // The spike also exceeds the deliberately generic over-pressure threshold.
            events.Add(new("DQ-06", "ThresholdMatch", 1800, 1801, [Pressure],
                "The reading crosses the same limit; this does not establish a real process upset.", OverPressureRule, 1800));
        }

        if (recordingGaps)
        {
            events.Add(new("DQ-04", "RecordingGap", 4860, 4875, [], "Fifteen missing timestamp rows."));
            events.Add(new("DQ-05", "DuplicateTimestamp", 6660, 6661, [], "Retained row repeats previous timestamp."));
        }

        // Normal stage labels only. Deliberate fault labels live in the separate answer key.
        int ScaleTick(int tick) => (int)((long)tick * ticks / 10800);
        Annotation[] timeline =
        [
            new(0, "Stage", "Ramp up", "Planned initial pumping ramp."),
            new(ScaleTick(300), "Stage", "Slickwater pad", "Zero proppant at stable target rate."),
            new(ScaleTick(1200), "Stage", "Proppant 0.5 ppg", "Planned surface concentration step."),
            new(ScaleTick(3000), "Stage", "Proppant 1.5 ppg", "Planned surface concentration step."),
            new(ScaleTick(4800), "Stage", "Proppant 2.5 ppg", "Planned surface concentration step."),
            new(ScaleTick(6600), "Stage", "Proppant 3.0 ppg", "Planned surface concentration step."),
            new(ScaleTick(9000), "Stage", "Flush", "Surface concentration returns to zero."),
            new(ScaleTick(10200), "Stage", "Ramp down", "Planned pumping ramp down."),
            new(ticks - 1, "Event", "Recording complete", "End of synthetic treatment.")
        ];

        SampleRow? Row(int tick)
        {
            if (recordingGaps && Signal.Between(tick, 4860, 4875)) return null;
            int phase = (int)((long)tick * 10800 / ticks);
            decimal target = phase < 300 ? 80m * phase / 300 :
                phase >= 10200 ? 80m * (10799 - phase) / 599 : 80m;
            decimal rate = Math.Max(0m, target + Signal.Noise(Seed, tick, 1, 4) / 10m);
            decimal surface = Concentration(phase);
            decimal bottomhole = Concentration(Math.Max(0, phase - 60));
            decimal pumpCount = Math.Round(target / 5m, 0, MidpointRounding.AwayFromZero);
            decimal pressure = 2000 + rate * 65 + bottomhole * 100 + Signal.Noise(Seed, tick, 0, 35);
            decimal tub = 61 + Signal.Noise(Seed, tick, 5, 12) / 10m;
            decimal? suction = 34 + Signal.Noise(Seed, tick, 6, 10) / 10m;
            decimal temperature = BaselineTemperature(tick, phase);

            if (cavitation && Signal.Between(tick, 2400, 2460))
            {
                tub = 20 + tick % 6;
                suction = 7 + tick % 6;
                rate = 64 + tick % 9;
                pressure = 7100 + (tick % 7) * 100;
            }
            if (pumpTrip && Signal.Between(tick, 3600, 3720))
            {
                pumpCount = 12;
                rate = 59 + Signal.Noise(Seed, tick, 1, 8) / 10m;
                pressure = 2000 + rate * 65 + bottomhole * 100;
            }
            if (screenout && Signal.Between(tick, 7200, 7320))
            {
                pressure = 8800 + (tick - 7200) * 10;
                rate = 70 - (tick - 7200) / 12m;
            }
            if (screenout && Signal.Between(tick, 7320, 7350))
            {
                rate = 32;
                pressure = 8400 - (tick - 7320) * 45;
            }

            decimal pumpDischarge = pressure + 120 + Signal.Noise(Seed, tick, 10, 10);
            if (sensorFaults)
            {
                if (tick == 1800) pressure = 11000; // only this sensor is corrupted
                if (Signal.Between(tick, 3000, 3120)) temperature = BaselineTemperature(2999, 2999);
                if (Signal.Between(tick, 4000, 4030)) suction = null;
            }
            decimal cleanRate = Math.Max(0, rate - surface * 2);
            int timestampTick = recordingGaps && tick == 6660 ? tick - 1 : tick;
            return new(timestampTick, [pressure, rate, cleanRate, surface, bottomhole, tub, suction,
                pumpCount, target > 0 ? 0.85m : 0m, temperature, pumpDischarge, target]);
        }

        return new(id, "fracturing", description, ticks, 1000, Seed, Channels, Units, Row, timeline,
            events.OrderBy(item => item.StartTick).ThenBy(item => item.Id, StringComparer.Ordinal).ToArray(),
            CreatePreset(id));
    }

    private static decimal BaselineTemperature(int tick, int phase) =>
        76 + phase / 1800m + Signal.Noise(Seed, tick, 9, 10) / 100m;

    private static decimal Concentration(int phase) => phase switch
    {
        >= 6600 and < 9000 => 3m,
        >= 4800 and < 6600 => 2.5m,
        >= 3000 and < 4800 => 1.5m,
        >= 1200 and < 3000 => 0.5m,
        _ => 0m
    };

    private static ImportPreset CreatePreset(string id) => new(1, id,
        [
            new("Hydraulic_Horsepower_HHP", "hhp", "Multiply", Pressure, Rate, 1d / 40.8),
            new("Pressure_Rate_of_Change_psi_sec", "psi/s", "RateOfChange", Pressure, null, 1, 1.5),
            new("Proppant_Delivery_Rate_lb_min", "lb/min", "Multiply", Rate, Surface, 42)
        ],
        [
            new(PumpTripRule, "Critical", [new(Pumps, "LessThan", 14), new(Surface, "GreaterThanOrEqual", 0.5m), new(Rate, "LessThan", 72)], "And"),
            new(CavitationRule, "Critical", [new(Tub, "LessThan", 28), new(Suction, "LessThan", 15), new(Rate, "LessThan", 75)], "And"),
            new(ScreenoutRule, "Warning", [new(Pressure, "GreaterThan", 8500), new(Rate, "LessThan", 74), new(Bottomhole, "GreaterThanOrEqual", 2.5m)], "And"),
            new(OverPressureRule, "Critical", [new(Pressure, "GreaterThanOrEqual", 9200)]),
            new(SensorSpikeRule, "Warning", [new(Pressure, "GreaterThan", 10000)])
        ],
        [
            new(Pressure, "Balanced", ["Spike", "StepChange"]),
            new(Rate, "Sensitive", ["Spike", "StepChange"]),
            new(Temperature, "Balanced", ["Flatline"]),
            new(Suction, "Sensitive", ["Dropout"])
        ]);
}
