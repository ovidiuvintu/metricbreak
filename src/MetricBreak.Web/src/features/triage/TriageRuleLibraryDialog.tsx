import { useId, useState } from "react";
import { Alert, Box, Button, DialogActions, DialogContent, DialogTitle, Stack, Tab, Tabs, TextField, Typography } from "@mui/material";
import { ModalDialog } from "../../shared/ModalDialog";
import { canAddLibraryRules, libraryChannelNotes, missingLibraryRules, ruleLibraryTitle, type BuiltInRuleCategory, type RuleLibraryProfile } from "./triageRuleLibrary";
import type { TriageChannelSchema } from "./triageApi";
import { isRuleEnabled, type TriageRuleDraft } from "./triageRules";
import { deleteUserRuleProfile, loadUserRuleProfiles, saveUserRuleProfile, type UserRuleProfile } from "./userRuleProfiles";

interface Props {
  open: boolean;
  onClose: () => void;
  onAdd: (rules: readonly TriageRuleDraft[]) => void;
  onRemove: (ids: readonly string[]) => void;
  onLoad: (rules: readonly TriageRuleDraft[]) => void;
  current: TriageRuleDraft[];
  profiles: RuleLibraryProfile[];
  channelNames: string[];
  observedChannels: TriageChannelSchema[];
  disabled: boolean;
}

type Category = BuiltInRuleCategory | "user-defined";
const categories: { id: Category; title: string }[] = [
  { id: "data-quality", title: "Data quality" },
  { id: "hydraulic-fracturing", title: "Hydraulic fracturing" },
  { id: "user-defined", title: "User-defined profiles" },
  { id: "demonstration", title: "Demonstration profiles" },
];

const errorMessage = (error: unknown) => error instanceof Error ? error.message : "Unable to access local rule profiles.";

function readSavedProfiles(): { profiles: UserRuleProfile[]; error: string | null } {
  try {
    return { profiles: loadUserRuleProfiles(), error: null };
  } catch (error) {
    return { profiles: [], error: errorMessage(error) };
  }
}

export function TriageRuleLibraryDialog({ open, onClose, onAdd, onRemove, onLoad, current, profiles, channelNames, observedChannels, disabled }: Props) {
  // Track only rules introduced by a bulk add in this dialog, never rules
  // that were already present or added individually.
  const [profileAdditions, setProfileAdditions] = useState<Record<string, string[]>>({});
  const [category, setCategory] = useState<Category>("data-quality");
  const [saved, setSaved] = useState(readSavedProfiles);
  const [name, setName] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<{ action: "load" | "delete"; profile: UserRuleProfile } | null>(null);
  const id = useId();
  const availableCategories = categories.filter(item => item.id === "user-defined" || profiles.some(profile => profile.category === item.id));
  const active = availableCategories.some(item => item.id === category) ? category : "data-quality";

  function addProfile(profile: RuleLibraryProfile) {
    if (disabled || !canAddLibraryRules(current, profile.rules)) return;
    const addedIds = missingLibraryRules(current, profile.rules).map(rule => rule.id);
    onAdd(profile.rules);
    setProfileAdditions(previous => ({
      ...previous,
      [profile.id]: [...new Set([...(previous[profile.id] ?? []), ...addedIds])],
    }));
  }

  function remove(ids: readonly string[]) {
    if (disabled) return;
    onRemove(ids);
    const removed = new Set(ids);
    setProfileAdditions(previous => Object.fromEntries(
      Object.entries(previous).map(([profileId, added]) => [profileId, added.filter(id => !removed.has(id))]),
    ));
  }

  function saveProfile() {
    try {
      const next = saveUserRuleProfile(name, current);
      setSaved({ profiles: next, error: null });
      setNotice(`Saved ${name.trim()}.`);
      setName("");
    } catch (error) {
      setSaved(previous => ({ ...previous, error: errorMessage(error) }));
      setNotice("");
    }
  }

  function confirmDelete(profile: UserRuleProfile) {
    try {
      setSaved({ profiles: deleteUserRuleProfile(profile.id), error: null });
      setNotice(`Deleted ${profile.name}.`);
      setPending(null);
    } catch (error) {
      setSaved(previous => ({ ...previous, error: errorMessage(error) }));
      setNotice("");
      setPending(null);
    }
  }

  return <ModalDialog open={open} onClose={onClose} fullWidth maxWidth="md" aria-labelledby={`${id}-title`}>
    <DialogTitle id={`${id}-title`}>Rule library</DialogTitle>
    <Tabs value={active} onChange={(_, value: Category) => { setCategory(value); setPending(null); }}
      aria-label="Rule library categories" variant="scrollable" scrollButtons="auto" sx={{ px: 2, flexShrink: 0 }}>
      {availableCategories.map(item => <Tab key={item.id} value={item.id} label={item.title}
        id={`${id}-tab-${item.id}`} aria-controls={`${id}-panel-${item.id}`} />)}
    </Tabs>
    <DialogContent dividers key={active}>
      <Stack role="tabpanel" id={`${id}-panel-${active}`} aria-labelledby={`${id}-tab-${active}`} spacing={2}>
        {active === "user-defined" ? <>
          <Typography variant="body2" color="text.secondary">
            Save a named copy of your current rules, including disabled rules. Profiles are stored locally in this browser and can be reused in other wells.
          </Typography>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { sm: "center" } }}>
            <TextField label="Profile name" size="small" value={name} fullWidth disabled={disabled}
              slotProps={{ htmlInput: { maxLength: 80 } }} onChange={event => { setName(event.target.value); setNotice(""); }} />
            <Button variant="contained" onClick={saveProfile} disabled={disabled || !name.trim() || current.length === 0}
              sx={{ flexShrink: 0 }}>Save current rules</Button>
          </Stack>
          {saved.error && <Alert severity="error">{saved.error}</Alert>}
          {notice && <Alert severity="success" role="status">{notice}</Alert>}
          {saved.profiles.length === 0 && <Typography color="text.secondary" variant="body2">No user-defined profiles saved.</Typography>}
          {saved.profiles.map(profile => <Box key={profile.id} sx={{ border: 1, borderColor: "divider", borderRadius: 1, p: 1.5 }}>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{profile.name}</Typography>
                <Typography color="text.secondary" variant="caption">{profile.rules.filter(isRuleEnabled).length}/{profile.rules.length} rules enabled</Typography>
              </Box>
              <Button size="small" variant="outlined" disabled={disabled} aria-label={`Load ${profile.name} profile`}
                onClick={() => { setNotice(""); setPending({ action: "load", profile }); }}>Load profile</Button>
              <Button size="small" color="inherit" disabled={disabled} aria-label={`Delete ${profile.name} profile`}
                onClick={() => { setNotice(""); setPending({ action: "delete", profile }); }}>Delete</Button>
            </Stack>
            {pending?.profile.id === profile.id && <Alert severity="warning" sx={{ mt: 1 }}>
              {pending.action === "load"
                ? `Replace the current ${current.length} rules with "${profile.name}"? Review channel mappings and scan again to apply the profile.`
                : `Delete "${profile.name}" from your saved profiles? Active rules will not change.`}
              <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                <Button size="small" variant="contained" color="warning" disabled={disabled}
                  onClick={() => {
                    if (pending.action === "delete") confirmDelete(profile);
                    else { onLoad(profile.rules); onClose(); }
                  }}>{pending.action === "load" ? "Replace rules" : "Confirm delete"}</Button>
                <Button size="small" onClick={() => setPending(null)}>Cancel</Button>
              </Stack>
            </Alert>}
            <Stack sx={{ mt: 1 }} spacing={0.5}>
              {profile.rules.map(rule => <Box key={rule.id} sx={{ borderTop: 1, borderColor: "divider", pt: 0.5 }}>
                <Typography variant="body2">{ruleLibraryTitle(rule)}{!isRuleEnabled(rule) ? " (off)" : ""}</Typography>
                {libraryChannelNotes(rule, channelNames, observedChannels).map((note, i) =>
                  <Typography key={i} variant="caption" color="text.secondary" sx={{ display: "block", overflowWrap: "anywhere" }}>{note}</Typography>)}
              </Box>)}
            </Stack>
          </Box>)}
        </> : <>
          <Typography variant="body2" color="text.secondary">
            Add or remove editable screening rules. Adding a removed rule restores its built-in settings. At most 20 enabled rules can be scanned.
            Confirm channel mappings and required units before scanning. Findings are evidence, not diagnoses.
          </Typography>
          {active === "demonstration" && <Alert severity="warning">Synthetic training and regression profiles only. Do not use these thresholds as field limits.</Alert>}
          {profiles.filter(profile => profile.category === active).map(profile => {
            const missing = missingLibraryRules(current, profile.rules);
            const undoIds = (profileAdditions[profile.id] ?? []).filter(id => current.some(rule => rule.id === id));
            return <Box key={profile.id} sx={{ border: 1, borderColor: "divider", borderRadius: 1, p: 1.5 }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: "center", justifyContent: "space-between" }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{profile.title}</Typography>
                <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: "wrap", justifyContent: "flex-end" }}>
                  {undoIds.length > 0 && <Button size="small" color="inherit"
                    aria-label={`Undo adding ${profile.title} profile`} disabled={disabled} onClick={() => remove(undoIds)}>
                    Undo add ({undoIds.length})
                  </Button>}
                  <Button size="small" variant="outlined" aria-label={`Add ${profile.title} profile`}
                    disabled={disabled || !canAddLibraryRules(current, profile.rules)} onClick={() => addProfile(profile)}>
                    {missing.length ? `Add profile (${missing.length})` : "Added"}
                  </Button>
                </Stack>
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
                    <Button size="small" color={added ? "inherit" : "primary"}
                      aria-label={`${added ? "Remove" : "Add"} ${title} from ${profile.title}`}
                      disabled={disabled || (!added && !canAddLibraryRules(current, [rule]))}
                      onClick={() => added ? remove([rule.id]) : onAdd([rule])}>
                      {added ? "Remove" : "Add"}
                    </Button>
                  </Stack>;
                })}
              </Stack>
            </Box>;
          })}
        </>}
      </Stack>
    </DialogContent>
    <DialogActions><Button onClick={onClose}>Done</Button></DialogActions>
  </ModalDialog>;
}
