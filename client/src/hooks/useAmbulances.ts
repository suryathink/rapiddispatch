import { api } from '../lib/api';
import { AMBULANCES_POLL_MS } from '../lib/constants';
import type { Ambulance } from '../types';
import { usePolling, type PollingState } from './usePolling';

const fetchAmbulances = async (signal: AbortSignal): Promise<Ambulance[]> => (await api.listAmbulances(signal)).data;

export function useAmbulances(): PollingState<Ambulance[]> {
  return usePolling(fetchAmbulances, AMBULANCES_POLL_MS);
}
