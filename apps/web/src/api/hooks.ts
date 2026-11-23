/**
 * Hooks do React Query para todas as rotas de docs/API.md, tipados com o contrato de
 * `@elderwatch/shared`. As mutações invalidam as consultas afetadas; o SSE cuida das
 * mudanças feitas por outras pessoas ou pela pulseira.
 */
import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';
import { TODAY_PAGE_SIZE } from '@elderwatch/shared';
import type {
  AlertCall,
  AlertClose,
  AlertDetail,
  AlertSummary,
  ConsentInput,
  Contact,
  ContactInput,
  DeviceCreate,
  DeviceDetail,
  DeviceSummary,
  DeviceTokenResponse,
  DeviceUpdate,
  ElderAdminInput,
  ElderCareUpdate,
  ElderDetail,
  FirmwareRelease,
  HistoryQuery,
  HistoryResponse,
  LoginRequest,
  Me,
  OtaJob,
  OtaRequest,
  OverviewResponse,
  PasswordChange,
  PeopleResponse,
  ProfileUpdate,
  PushSubscriptionInput,
  ReadingPeriod,
  ReadingsResponse,
  Recipient,
  RecipientInput,
  SystemHealth,
  UserCreate,
  UserRef,
  UserSummary,
  UserUpdate,
} from '@elderwatch/shared';
import { dropPushSubscription } from '../lib/push';
import { api, qs } from './client';
import { qk } from './keys';

type QOpts<T> = Omit<UseQueryOptions<T, Error, T, readonly unknown[]>, 'queryKey' | 'queryFn'>;

// ---------------------------------------------------------------------------
// Sessão e perfil
// ---------------------------------------------------------------------------

export function useMe(opts?: QOpts<Me>) {
  return useQuery({
    queryKey: qk.me,
    queryFn: () => api.get<Me>('/api/me', { skipAuthRedirect: true }),
    staleTime: 60_000,
    retry: false,
    ...opts,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: LoginRequest) => api.post<Me>('/api/auth/login', body, { skipAuthRedirect: true }),
    onSuccess: (me) => {
      qc.clear();
      qc.setQueryData(qk.me, me);
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      // Antes de encerrar a sessão, este aparelho deixa de receber os alertas da conta.
      await dropPushSubscription((endpoint) => api.delete<void>('/api/push/subscriptions', { endpoint }, { skipAuthRedirect: true }));
      return api.post<void>('/api/auth/logout', undefined, { skipAuthRedirect: true });
    },
    onSettled: () => qc.clear(),
  });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ProfileUpdate) => api.patch<Me>('/api/me', body),
    onSuccess: (me) => {
      qc.setQueryData(qk.me, me);
      void qc.invalidateQueries({ queryKey: qk.overview });
    },
  });
}

export function useChangePassword() {
  return useMutation({ mutationFn: (body: PasswordChange) => api.post<void>('/api/me/password', body) });
}

// ---------------------------------------------------------------------------
// Pessoas e visão geral
// ---------------------------------------------------------------------------

export function usePeople(opts?: QOpts<PeopleResponse>) {
  return useQuery({ queryKey: qk.people, queryFn: () => api.get<PeopleResponse>('/api/people'), ...opts });
}

export function useOverview(todayLimit: number, opts?: QOpts<OverviewResponse>) {
  return useQuery({
    queryKey: qk.overviewToday(todayLimit),
    queryFn: () => api.get<OverviewResponse>(`/api/overview${qs({ todayLimit: todayLimit === TODAY_PAGE_SIZE ? undefined : todayLimit })}`),
    ...opts,
  });
}

export function useElder(id: string | undefined, opts?: QOpts<ElderDetail>) {
  return useQuery({
    queryKey: qk.elder(id ?? ''),
    queryFn: () => api.get<ElderDetail>(`/api/elders/${id}`),
    enabled: !!id,
    ...opts,
  });
}

export function useElderReadings(id: string | undefined, days: ReadingPeriod, opts?: QOpts<ReadingsResponse>) {
  return useQuery({
    queryKey: qk.readings(id ?? '', days),
    queryFn: () => api.get<ReadingsResponse>(`/api/elders/${id}/readings${qs({ days })}`),
    enabled: !!id,
    ...opts,
  });
}

function invalidatePeople(qc: ReturnType<typeof useQueryClient>, elderId?: string) {
  void qc.invalidateQueries({ queryKey: qk.people });
  void qc.invalidateQueries({ queryKey: qk.overview });
  if (elderId) void qc.invalidateQueries({ queryKey: qk.elder(elderId) });
}

export function useUpdateElder(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ElderCareUpdate | Partial<ElderAdminInput>) => api.patch<ElderDetail>(`/api/elders/${id}`, body),
    onSuccess: (detail) => {
      qc.setQueryData(qk.elder(id), detail);
      invalidatePeople(qc, id);
    },
  });
}

export function useCreateElder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ElderAdminInput) => api.post<ElderDetail>('/api/elders', body),
    onSuccess: () => invalidatePeople(qc),
  });
}

export function useDeleteElder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/api/elders/${id}`),
    onSuccess: () => {
      invalidatePeople(qc);
      void qc.invalidateQueries({ queryKey: qk.devices });
    },
  });
}

function consentChanged(qc: ReturnType<typeof useQueryClient>, id: string, detail: ElderDetail) {
  qc.setQueryData(qk.elder(id), detail);
  invalidatePeople(qc, id);
  void qc.invalidateQueries({ queryKey: qk.devices });
}

export function useRecordConsent(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ConsentInput) => api.post<ElderDetail>(`/api/elders/${id}/consent`, body),
    onSuccess: (detail) => consentChanged(qc, id, detail),
  });
}

/** Revogação (LGPD): a pulseira da pessoa é pausada no servidor. */
export function useRevokeConsent(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete<ElderDetail>(`/api/elders/${id}/consent`),
    onSuccess: (detail) => consentChanged(qc, id, detail),
  });
}

/** URL para baixar o JSON com todos os dados de um idoso (portabilidade, LGPD). */
export const elderExportUrl = (id: string) => `/api/elders/${id}/export`;

// ---------------------------------------------------------------------------
// Contatos de emergência
// ---------------------------------------------------------------------------

export function useContacts(elderId: string | undefined, opts?: QOpts<Contact[]>) {
  return useQuery({
    queryKey: qk.contacts(elderId ?? ''),
    queryFn: () => api.get<Contact[]>(`/api/elders/${elderId}/contacts`),
    enabled: !!elderId,
    ...opts,
  });
}

function invalidateContacts(qc: ReturnType<typeof useQueryClient>, elderId?: string) {
  void qc.invalidateQueries({ queryKey: elderId ? qk.contacts(elderId) : ['contacts'] });
  void qc.invalidateQueries({ queryKey: qk.overview });
  void qc.invalidateQueries({ queryKey: elderId ? qk.elder(elderId) : ['elder'] });
}

export function useCreateContact(elderId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ContactInput) => api.post<Contact>(`/api/elders/${elderId}/contacts`, body),
    onSuccess: () => invalidateContacts(qc, elderId),
  });
}

export function useUpdateContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ContactInput }) => api.patch<Contact>(`/api/contacts/${id}`, body),
    onSuccess: (c) => invalidateContacts(qc, c.elderId),
  });
}

export function useDeleteContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string; elderId: string }) => api.delete<void>(`/api/contacts/${id}`),
    onSuccess: (_d, v) => invalidateContacts(qc, v.elderId),
  });
}

export function useCreateRecipient() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RecipientInput) => api.post<Recipient>('/api/recipients', body),
    onSuccess: () => invalidateContacts(qc),
  });
}

export function useUpdateRecipient() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ key, body }: { key: string; body: ContactInput }) =>
      api.patch<Recipient>(`/api/recipients/${encodeURIComponent(key)}`, body),
    onSuccess: () => invalidateContacts(qc),
  });
}

export function useDeleteRecipient() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (key: string) => api.delete<void>(`/api/recipients/${encodeURIComponent(key)}`),
    onSuccess: () => invalidateContacts(qc),
  });
}

// ---------------------------------------------------------------------------
// Alertas
// ---------------------------------------------------------------------------

export function useActiveAlerts(opts?: QOpts<AlertSummary[]>) {
  return useQuery({ queryKey: qk.alertsActive, queryFn: () => api.get<AlertSummary[]>('/api/alerts/active'), ...opts });
}

export function useAlert(id: string | undefined, opts?: QOpts<AlertDetail>) {
  return useQuery({
    queryKey: qk.alert(id ?? ''),
    queryFn: () => api.get<AlertDetail>(`/api/alerts/${id}`),
    enabled: !!id,
    ...opts,
  });
}

export function useHistory(query: HistoryQuery, opts?: QOpts<HistoryResponse>) {
  return useQuery({
    queryKey: qk.history(query),
    queryFn: () => api.get<HistoryResponse>(`/api/alerts${qs({ ...query })}`),
    ...opts,
  });
}

/** URLs de download do histórico (mesmos filtros da tela). */
export const historyReportUrl = (q: HistoryQuery) => `/api/alerts/report.pdf${qs({ ...q })}`;
export const historyCsvUrl = (q: HistoryQuery) => `/api/alerts/export.csv${qs({ ...q })}`;

function invalidateAlert(qc: ReturnType<typeof useQueryClient>, id: string) {
  void qc.invalidateQueries({ queryKey: qk.alert(id) });
  void qc.invalidateQueries({ queryKey: qk.alertsActive });
  void qc.invalidateQueries({ queryKey: qk.people });
  void qc.invalidateQueries({ queryKey: qk.overview });
  void qc.invalidateQueries({ queryKey: qk.historyAll });
}

/** Marca o alerta como aberto por este usuário (primeira resposta). Idempotente. */
export function useAlertSeen() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<void>(`/api/alerts/${id}/seen`),
    onSuccess: (_d, id) => invalidateAlert(qc, id),
  });
}

/** Confirma que o alerta foi exibido neste painel (entrega, RN03). Idempotente. */
export function useAlertDisplayed() {
  return useMutation({ mutationFn: (id: string) => api.post<void>(`/api/alerts/${id}/displayed`) });
}

export function useAlertOnTheWay() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<AlertDetail>(`/api/alerts/${id}/on-the-way`),
    onSuccess: (detail) => {
      qc.setQueryData(qk.alert(detail.id), detail);
      invalidateAlert(qc, detail.id);
    },
  });
}

export function useAlertCall() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: AlertCall }) => api.post<void>(`/api/alerts/${id}/call`, body),
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: qk.alert(v.id) }),
  });
}

export function useAlertClose() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: AlertClose }) => api.post<AlertDetail>(`/api/alerts/${id}/close`, body),
    onSuccess: (detail) => {
      qc.setQueryData(qk.alert(detail.id), detail);
      invalidateAlert(qc, detail.id);
      void qc.invalidateQueries({ queryKey: qk.elder(detail.elder.id) });
    },
  });
}

// ---------------------------------------------------------------------------
// Pulseiras, firmware e OTA
// ---------------------------------------------------------------------------

export function useDevices(opts?: QOpts<DeviceSummary[]>) {
  return useQuery({ queryKey: qk.devices, queryFn: () => api.get<DeviceSummary[]>('/api/devices'), ...opts });
}

export function useDevice(id: string | undefined, opts?: QOpts<DeviceDetail>) {
  return useQuery({
    queryKey: qk.device(id ?? ''),
    queryFn: () => api.get<DeviceDetail>(`/api/devices/${id}`),
    enabled: !!id,
    ...opts,
  });
}

function invalidateDevices(qc: ReturnType<typeof useQueryClient>, id?: string) {
  void qc.invalidateQueries({ queryKey: qk.devices });
  if (id) void qc.invalidateQueries({ queryKey: qk.device(id) });
  void qc.invalidateQueries({ queryKey: qk.people });
  void qc.invalidateQueries({ queryKey: qk.overview });
}

export function useCreateDevice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: DeviceCreate) => api.post<DeviceTokenResponse>('/api/devices', body),
    onSuccess: () => invalidateDevices(qc),
  });
}

export function useUpdateDevice(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: DeviceUpdate) => api.patch<DeviceSummary>(`/api/devices/${id}`, body),
    onSuccess: () => invalidateDevices(qc, id),
  });
}

export function useRotateDeviceToken(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<DeviceTokenResponse>(`/api/devices/${id}/token`),
    onSuccess: () => invalidateDevices(qc, id),
  });
}

export function useDeleteDevice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/api/devices/${id}`),
    onSuccess: () => invalidateDevices(qc),
  });
}

export function useRequestOta(deviceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: OtaRequest) => api.post<OtaJob>(`/api/devices/${deviceId}/ota`, body),
    onSuccess: () => {
      invalidateDevices(qc, deviceId);
      void qc.invalidateQueries({ queryKey: qk.firmware });
    },
  });
}

export function useCancelOta(deviceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete<void>(`/api/devices/${deviceId}/ota`),
    onSuccess: () => invalidateDevices(qc, deviceId),
  });
}

export function useSystemHealth(opts?: QOpts<SystemHealth>) {
  return useQuery({ queryKey: qk.system, queryFn: () => api.get<SystemHealth>('/api/admin/system'), ...opts });
}

export function useFirmware(opts?: QOpts<FirmwareRelease[]>) {
  return useQuery({ queryKey: qk.firmware, queryFn: () => api.get<FirmwareRelease[]>('/api/firmware'), ...opts });
}

export function useUploadFirmware() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { version: string; notes: string; file: File }) => {
      const form = new FormData();
      form.set('version', input.version);
      form.set('notes', input.notes);
      form.set('file', input.file);
      return api.post<FirmwareRelease>('/api/firmware', undefined, { form });
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.firmware }),
  });
}

export function usePublishFirmware() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<FirmwareRelease>(`/api/firmware/${id}/publish`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.firmware });
      void qc.invalidateQueries({ queryKey: qk.devices });
    },
  });
}

export function useRetireFirmware() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<FirmwareRelease>(`/api/firmware/${id}/retire`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.firmware }),
  });
}

export function useDeleteFirmware() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/api/firmware/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.firmware }),
  });
}

// ---------------------------------------------------------------------------
// Usuários
// ---------------------------------------------------------------------------

export function useUsers(opts?: QOpts<UserSummary[]>) {
  return useQuery({ queryKey: qk.users, queryFn: () => api.get<UserSummary[]>('/api/users'), ...opts });
}

export function useUserOptions(opts?: QOpts<UserRef[]>) {
  return useQuery({ queryKey: qk.userOptions, queryFn: () => api.get<UserRef[]>('/api/users/options'), staleTime: 60_000, ...opts });
}

export function useCreateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UserCreate) => api.post<UserSummary>('/api/users', body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.users }),
  });
}

export function useUpdateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UserUpdate }) => api.patch<UserSummary>(`/api/users/${id}`, body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.users }),
  });
}

export function useDeleteUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/api/users/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.users }),
  });
}

// ---------------------------------------------------------------------------
// Push
// ---------------------------------------------------------------------------

export function usePushSubscribe() {
  return useMutation({ mutationFn: (body: PushSubscriptionInput) => api.post<void>('/api/push/subscriptions', body) });
}

export function usePushUnsubscribe() {
  return useMutation({
    mutationFn: (endpoint: string) => api.delete<void>('/api/push/subscriptions', { endpoint }),
  });
}

export function usePushTest() {
  return useMutation({ mutationFn: () => api.post<void>('/api/push/test') });
}
