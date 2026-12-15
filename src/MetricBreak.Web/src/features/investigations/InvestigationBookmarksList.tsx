import { useState } from "react";
import { Box, Button, CircularProgress, Divider, IconButton, ListItemButton, Stack, Tooltip, Typography } from "@mui/material";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlined";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import { formatBookmarkTime } from "./formatBookmarkTime";
import type { InvestigationBookmark } from "./investigationTypes";

interface InvestigationBookmarksListProps {
  bookmarks: InvestigationBookmark[];
  loading: boolean;
  disabled: boolean;
  saved: boolean;
  timestampOrigin: "Unix" | "Elapsed";
  currentSequence?: number | null;
  onSeek: (sequence: number) => void;
  onEdit: (bookmark: InvestigationBookmark) => void;
  onDelete: (bookmarkId: string) => void;
}

export function InvestigationBookmarksList({
  bookmarks, loading, disabled, saved, timestampOrigin, currentSequence, onSeek, onEdit, onDelete,
}: InvestigationBookmarksListProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const ordered = [...bookmarks].sort((left, right) =>
    left.sampleSequence - right.sampleSequence || left.bookmarkId.localeCompare(right.bookmarkId));
  const previous = currentSequence == null ? undefined : ordered.findLast(item => item.sampleSequence < currentSequence);
  const next = currentSequence == null ? undefined : ordered.find(item => item.sampleSequence > currentSequence);
  const navigate = (bookmark: InvestigationBookmark) => {
    setSelectedId(bookmark.bookmarkId);
    onSeek(bookmark.sampleSequence);
  };
  if (loading) {
    return <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}><CircularProgress size={24} /></Box>;
  }
  if (bookmarks.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
        {saved
          ? "No bookmarks yet. Pause at an interesting sample and add one."
          : "Bookmarks stay in this draft until you save the investigation."}
      </Typography>
    );
  }
  return (
    <Stack divider={<Divider flexItem />} spacing={0}>
      {currentSequence != null && (
        <Stack direction="row">
          <Button size="small" disabled={disabled || !previous} onClick={() => previous && navigate(previous)}>Previous bookmark</Button>
          <Button size="small" disabled={disabled || !next} onClick={() => next && navigate(next)}>Next bookmark</Button>
        </Stack>
      )}
      {ordered.map((bookmark) => (
        <Box key={bookmark.bookmarkId} sx={{ display: "flex", alignItems: "flex-start", gap: 0.5 }}>
          <ListItemButton dense disabled={disabled} selected={bookmark.bookmarkId === selectedId} onClick={() => navigate(bookmark)}
            sx={{ flex: 1, alignItems: "flex-start", flexDirection: "column" }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {bookmark.title?.trim() || `Sample ${bookmark.sampleSequence.toLocaleString()}`}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              #{bookmark.sampleSequence.toLocaleString()} · {formatBookmarkTime(bookmark.timestampNanoseconds, timestampOrigin)}
            </Typography>
            {bookmark.annotation && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{bookmark.annotation}</Typography>
            )}
          </ListItemButton>
          <Stack direction="row" sx={{ pt: 0.5, flexShrink: 0 }}>
            <Tooltip title="Edit bookmark">
              <span><IconButton size="small" aria-label="Edit bookmark" disabled={disabled} onClick={() => onEdit(bookmark)}>
                <EditOutlinedIcon fontSize="small" />
              </IconButton></span>
            </Tooltip>
            <Tooltip title="Delete bookmark">
              <span><IconButton size="small" color="error" aria-label="Delete bookmark" disabled={disabled} onClick={() => onDelete(bookmark.bookmarkId)}>
                <DeleteOutlineIcon fontSize="small" />
              </IconButton></span>
            </Tooltip>
          </Stack>
        </Box>
      ))}
    </Stack>
  );
}
