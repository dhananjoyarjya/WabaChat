import type { PlanId } from './lib/constants';

export type UserRole = 'customer' | 'employee' | 'admin';

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  last_seen: string;
  retention_warned_at?: string | null;
  created_at: string;
}

export interface Subscription {
  id: string;
  user_id: string;
  plan_id: PlanId;
  status: 'active' | 'expired' | 'cancelled';
  starts_at: string;
  expires_at: string | null;
  custom_storage_gb: number | null;
}

export interface StorageState {
  totalGb: number;
  usedGb: number;
  baseGb: number;
  addonGb: number;
  bytesUsed: number;
}

export interface SupportSession {
  id: string;
  customer_id: string;
  employee_id: string | null;
  employee_name: string | null;
  status: 'waiting' | 'active' | 'closed';
  created_at: string;
  updated_at?: string;
}

export interface SupportMessage {
  id: string;
  session_id: string;
  sender_id: string;
  sender_kind: 'customer' | 'employee' | 'system';
  body: string;
  created_at: string;
}

export interface EmployeePresence {
  employee_id: string;
  online: boolean;
  current_screen: string | null;
  last_online: string | null;
  last_offline: string | null;
}

export interface HealthStatus {
  ok: boolean;
  supabaseUrl: string;
  schemaReady: boolean;
  schemaError: string | null;
  integrations: {
    supabaseAdmin: boolean;
    razorpay: boolean;
    razorpayWebhook: boolean;
    metaApp: boolean;
    metaWebhookVerify: boolean;
    fcmServer: boolean;
  };
}
