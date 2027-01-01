import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from "@mui/material";
import { canAddLibraryRules, libraryChannelNotes, missingLibraryRules, ruleLibraryTitle, type RuleLibraryProfile } from "./triageRuleLibrary";
import type { TriageChannelSchema } from "./triageApi";
import type { TriageRuleDraft } from "./triageRules";

interface Props {
  open: boolean;
  onClose: () => void;
  onAdd: (rules: readonly TriageRuleDraft[]) => void;
  current: TriageRuleDraft[];
  profiles: RuleLibraryProfile[];
  channelNames: string[];
  observedChannels: TriageChannelSchema[];
  disabled: boolean;
}

export function TriageRuleLibraryDialog({ open, onClose, onAdd, current, profiles, channelNames, observedChannels, disabled }: Props) {
  return <Dialog open={open} onClose={onClose} fullWidth maxWidth="md" aria-labelledby="triage-rule-library-title">
    <DialogTitle id="triage-rule-library-title">Rule library</DialogTitle>
    <DialogContent dividers>
      <Stack spacing={2}>
        <Typography variant="body2" color="text.secondary">
          Add editable screening rules without replacing your current rules. At most 20 enabled rules can be scanned.
          Confirm channel mappings and required units before scanning. Findings are evidence, not diagnoses.
        </Typography>
        {profiles.map(profile => {
          const missing = missingLibraryRules(current, profile.rules);
          return <Box key={profile.id} sx={{ border: 1, borderColor: "divider", borderRadius: 1, p: 1.5 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", justifyContent: "space-between" }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{profile.title}</Typography>
              <Button size="small" variant="outlined" aria-label={`Add ${profile.title} profile`}
                disabled={disabled || !canAddLibraryRules(current, profile.rules)} onClick={() => onAdd(profile.rules)}>
                {missing.length ? `Add profile (${missing.length})` : "Added"}
              </Button>
            </Stack>
            <Typography variant="body2" color="text.secondary">{profile.description}</Typography>
            <Stack sx={{ mt: 1 }} spacing={0.5}>
              {profile.rules.map(rule => {
                const title = ruleLibraryTitle(rule);
                const added = missingLibraryRules(current, [rule]).length === 0;
                return <Stack key={rule.id} direction="row" spacing={1}
                  sx={{ alignItems: "center", borderTop: 1, borderColor: "divider", pt: 0.5 }}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="body2">{title}</Typography>
                    {libraryChannelNotes(rule, channelNames, observedChannels).map((note, i) =>
                      <Typography key={i} variant="caption" color="text.secondary" sx={{ display: "block", overflowWrap: "anywhere" }}>{note}</Typography>)}
                    {rule.enabled === false && <Typography variant="caption" color="text.secondary">Added off — choose a channel before enabling.</Typography>}
                  </Box>
                  <Button size="small" aria-label={`Add ${title} from ${profile.title}`}
                    disabled={disabled || !canAddLibraryRules(current, [rule])} onClick={() => onAdd([rule])}>
                    {added ? "Added" : "Add"}
                  </Button>
                </Stack>;
              })}
            </Stack>
          </Box>;
        })}
      </Stack>
    </DialogContent>
    <DialogActions><Button onClick={onClose}>Done</Button></DialogActions>
  </Dialog>;
}
