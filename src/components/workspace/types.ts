export interface PipelineStageDto {
  id: string;
  name: string;
  position: number;
  stageType: "open" | "won" | "lost";
}

export interface TouchpointDto {
  id: string;
  source_type: string;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  occurred_at: string;
}

export interface LeadDto {
  id: string;
  title: string;
  stage_id: string;
  stage_name: string;
  stage_type: "open" | "won" | "lost";
  amount_minor: number;
  currency: string;
  closed_at: string | null;
  created_at: string;
  full_name: string | null;
  phone_e164: string | null;
  email_lower: string | null;
  first_touch: TouchpointDto | null;
  last_touch: TouchpointDto | null;
  touchpoints: TouchpointDto[];
}

export interface ApiKeyDto {
  id: string;
  name: string;
  key_prefix: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface AdSpendDto {
  id: string;
  periodMonth: string;
  utmSource: string;
  utmCampaign: string;
  spendMinor: number;
  currency: string;
}

export interface ImportJobDto {
  id: string;
  filename: string;
  status: string;
  totalRows: number;
  matchedRows: number;
  createdLeads: number;
  errors: Array<{ row: number; message: string }>;
  createdAt: string;
}
