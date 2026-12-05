export type RequestStatus = 'pending' | 'approved' | 'rejected';

export interface AppFeature {
  title: string;
  description: string;
}

export interface AppInfo {
  appName: string;
  tagline: string;
  description: string;
  version: string;
  platform: string;
  ownerName?: string;
  ownerTitle?: string;
  ownerEmail: string;
  releaseNotes: string[];
  features: AppFeature[];
}

export interface PackageEntry {
  name: string;
  size: number;
}

export interface PackageInfo {
  filename: string;
  softwareName?: string;
  sizeBytes: number;
  sha256: string;
  uploadedAt: string;
  contentsPreview: PackageEntry[];
  downloadCount: number;
  isDefaultSample: boolean;
  isRemoved?: boolean;
}

export interface PublicPortalData {
  appInfo: AppInfo;
  currentPackage: PackageInfo;
  smtpConfigured: boolean;
}

export interface CreateRequestPayload {
  requesterName: string;
  requesterEmail: string;
  organization: string;
  reason: string;
}

export interface CreateRequestResponse {
  requestId: string;
  requesterSecret: string;
  status: RequestStatus;
  emailNotificationSent: boolean;
  emailNotificationError: string | null;
  ownerEmailMasked: string;
}

export interface RequesterStatusResponse {
  id: string;
  requesterName: string;
  requesterEmail: string;
  status: RequestStatus;
  createdAt: string;
  decidedAt: string | null;
  downloadUrl: string | null;
  packageFilename: string;
}

export interface AdminRequestItem {
  id: string;
  requesterName: string;
  requesterEmail: string;
  organization: string;
  reason: string;
  status: RequestStatus;
  createdAt: string;
  decidedAt: string | null;
  downloadCount: number;
  emailNotificationSent: boolean;
  emailNotificationError: string | null;
  approvalEmailSent: boolean;
}

export interface AuthStatusResponse {
  configured: boolean;
  authenticated: boolean;
  ownerEmail: string;
  smtpConfigured: boolean;
}
