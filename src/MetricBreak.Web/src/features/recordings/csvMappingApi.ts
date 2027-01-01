import type { CsvChannelMapping } from "./channelMappings";
import { apiRequest } from "../../shared/api/httpClient";

export interface CsvMappingColumn {
  name: string;
  unit: string | null;
}

export interface SaveCsvMappingRequest {
  name: string;
  columns: CsvMappingColumn[];
  timestampColumnIndex: number;
  timestampFormat: string;
  timestampTimeColumnIndex?: number | null;
  channelMappings?: CsvChannelMapping[] | null;
}

export interface CsvMappingProfile extends SaveCsvMappingRequest {
  id: string;
}

export const csvMappingApi = {
  list: () => apiRequest<CsvMappingProfile[]>("/api/csv-mappings"),
  save: (mapping: SaveCsvMappingRequest) =>
    apiRequest<CsvMappingProfile>("/api/csv-mappings", {
      method: "PUT", body: JSON.stringify(mapping),
    }),
  remove: (id: string) =>
    apiRequest<void>(`/api/csv-mappings/${encodeURIComponent(id)}`, { method: "DELETE" }),
};
