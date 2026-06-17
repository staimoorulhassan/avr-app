'use client';

import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { env } from 'next-runtime-env';

export interface CampaignKpi {
  campaignId: string;
  activeCalls: number;
  callsPerHour: number;
  connectRate: number;
  totalDials: number;
  totalConnects: number;
  optOuts: number;
  alertFired: boolean;
}

const DEFAULT_KPI: CampaignKpi = {
  campaignId: '',
  activeCalls: 0,
  callsPerHour: 0,
  connectRate: 0,
  totalDials: 0,
  totalConnects: 0,
  optOuts: 0,
  alertFired: false,
};

export function useCampaign(campaignId: string | null) {
  const [kpi, setKpi] = useState<CampaignKpi>(DEFAULT_KPI);
  const [isConnected, setIsConnected] = useState(false);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    if (!campaignId) return;

    const apiUrl = env('NEXT_PUBLIC_API_URL') ?? 'http://localhost:5000';
    const token =
      typeof window !== 'undefined' ? localStorage.getItem('token') : null;

    const socket: Socket = io(`${apiUrl}/calls`, {
      auth: token ? { token } : undefined,
      transports: ['websocket'],
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      setIsConnected(true);
      socket.emit('joinCampaign', campaignId);
    });

    socket.on('disconnect', () => {
      setIsConnected(false);
    });

    socket.on('campaign.kpi', (data: CampaignKpi) => {
      if (data.campaignId === campaignId) {
        setKpi(data);
      }
    });

    return () => {
      socket.emit('leaveCampaign', campaignId);
      socket.disconnect();
      socketRef.current = null;
      setIsConnected(false);
    };
  }, [campaignId]);

  return { kpi, isConnected };
}
