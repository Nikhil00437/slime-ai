import React, { createContext, useContext, useMemo, useState } from 'react';
import { useConversations } from './ConversationContext';
import {
  AggregatedAnalytics,
  TimeRange,
  aggregateAnalytics,
  exportAnalyticsCsv,
  exportAnalyticsJson,
} from '../lib/analyticsStore';

export interface AnalyticsContextType {
  timeRange: TimeRange;
  setTimeRange: (range: TimeRange) => void;
  selectedProvider: string;
  setSelectedProvider: (provider: string) => void;
  analytics: AggregatedAnalytics;
  refreshAnalytics: () => void;
  exportJson: () => void;
  exportCsv: () => void;
}

const AnalyticsContext = createContext<AnalyticsContextType | undefined>(undefined);

export const AnalyticsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { conversations } = useConversations();
  const [timeRange, setTimeRange] = useState<TimeRange>('all');
  const [selectedProvider, setSelectedProvider] = useState<string>('all');
  const [refreshKey, setRefreshKey] = useState(0);

  const analytics = useMemo(() => {
    // Re-aggregate metrics when conversations, timeRange, selectedProvider, or refreshKey changes
    return aggregateAnalytics(conversations, timeRange, selectedProvider);
  }, [conversations, timeRange, selectedProvider, refreshKey]);

  const refreshAnalytics = () => setRefreshKey((prev) => prev + 1);

  const exportJson = () => {
    const data = exportAnalyticsJson(analytics);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `slime-analytics-${timeRange}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportCsv = () => {
    const data = exportAnalyticsCsv(analytics);
    const blob = new Blob([data], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `slime-analytics-${timeRange}-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <AnalyticsContext.Provider
      value={{
        timeRange,
        setTimeRange,
        selectedProvider,
        setSelectedProvider,
        analytics,
        refreshAnalytics,
        exportJson,
        exportCsv,
      }}
    >
      {children}
    </AnalyticsContext.Provider>
  );
};

export function useAnalytics(): AnalyticsContextType {
  const context = useContext(AnalyticsContext);
  if (!context) {
    throw new Error('useAnalytics must be used within an AnalyticsProvider');
  }
  return context;
}
