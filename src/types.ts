export type PageView =
  | 'landing'
  | 'live'
  | 'scanner'
  | 'log'
  | 'analytics'
  | 'settings';

export type CameraId = 'silkboard' | 'mgroad';

export type ViolationType =
  | 'No Helmet'
  | 'Triple Riding'
  | 'Wrong Lane'
  | 'Signal Jump'
  | 'No Seatbelt'
  | 'Overspeeding'
  | 'Phone While Driving'
  | 'Wrong Side Driving'
  | 'Illegal Parking'
  | 'Zebra Crossing Stop'
  | 'Reckless Driving'
  | 'Tinted Glass'
  | 'No Number Plate'
  | 'Overloaded Vehicle';

export type ViolationCategory =
  | 'Safety'
  | 'Lane & Signal'
  | 'Speed & Driving'
  | 'Parking & Zone'
  | 'Vehicle & Plate';

export type ViolationSeverity = 'High' | 'Medium' | 'Low';

export type CitationStatus = 'Pending' | 'Issued' | 'Dismissed';

export interface ViolationMeta {
  type: ViolationType;
  fineAmount: number;
  fine: string;
  category: ViolationCategory;
  severity: ViolationSeverity;
  defaultVehicle: string;
  description: string;
  tone: 'secondary' | 'primary' | 'warning';
}

export interface BoundingBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface ViolationRecord {
  id: string;
  plate: string;
  vehicleClass: string;
  violationType: ViolationType;
  cameraId: CameraId;
  junctionLabel: string;
  confidence: number;
  timestamp: string;
  status: CitationStatus;
  fine: string;
  imageUrl?: string;
  plateCropUrl?: string;
  box?: BoundingBox;
  notes?: string;
  frameRef?: string;
}

export interface SystemSettings {
  modelWeights: string;
  ocrRegion: string;
  confidenceThreshold: number;
  nmsIouThreshold: number;
  autoSaveCrops: boolean;
  duplicateCooldown: boolean;
  inferenceUrl: string;
  projectRef: string;
  enabledViolations: ViolationType[];
}

export interface ScanDetection {
  id: string;
  plate: string;
  vehicleClass: string;
  violationType: ViolationType;
  confidence: number;
  notes: string;
  frameRef: string;
  box: BoundingBox;
  imageUrl?: string;
  cameraId?: CameraId;
}

export interface ToastNotice {
  id: number;
  message: string;
  tone: 'success' | 'info' | 'warning';
}

export interface EnforcementBriefing {
  headline: string;
  riskLevel: 'Moderate' | 'Elevated' | 'High' | 'Critical';
  summary: string;
  hotspots: Array<{
    corridor: string;
    focusRule: string;
    recommendation: string;
  }>;
  priorityActions: string[];
  inferenceMs?: number;
}
