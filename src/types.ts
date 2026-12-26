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
  | 'No Seatbelt'
  | 'Wrong Lane'
  | 'Signal Jump'
  | 'Wrong Side Driving'
  | 'Overspeeding'
  | 'Phone While Driving'
  | 'Reckless Driving'
  | 'Illegal Parking'
  | 'Zebra Crossing Stop'
  | 'Tinted Glass'
  | 'No Number Plate'
  | 'Overloaded Vehicle'
  | 'Modified Silencer / Exhaust'
  | 'High Beam Glare'
  | 'Tailgating'
  | 'Footpath Riding'
  | 'One-Way Entry'
  | 'Illegal U-Turn'
  | 'Emergency Lane Blocking'
  | 'Uncovered Hazardous Load'
  | 'Child Front-Seat / Lap'
  | 'Sunroof Standing';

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
  verified?: boolean;
  verifierNote?: string;
  ensembleScore?: number;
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
  verified?: boolean;
  verifierNote?: string;
  ensembleScore?: number;
}

export interface FrameQualityMetrics {
  width: number;
  height: number;
  sharpness: number;
  brightness: number;
  glarePct: number;
  condition: 'Clear' | 'Low Light' | 'Motion Blur' | 'High Glare';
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
