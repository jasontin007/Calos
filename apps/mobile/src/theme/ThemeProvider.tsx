import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import type { ThemeMode } from '@calos/shared';
import { DARK_COLORS, LIGHT_COLORS, type ThemeColors } from './tokens';

export interface ThemeContextValue {
  colors: ThemeColors;
  isDark: boolean;
  themeMode: ThemeMode;
  resolvedScheme: 'light' | 'dark';
}

const ThemeContext = createContext<ThemeContextValue>({
  colors: LIGHT_COLORS,
  isDark: false,
  themeMode: 'system',
  resolvedScheme: 'light',
});

export interface ThemeProviderProps {
  themeMode: ThemeMode;
  children: React.ReactNode;
}

export function ThemeProvider({ themeMode, children }: ThemeProviderProps) {
  const systemScheme = useColorScheme();

  const value = useMemo<ThemeContextValue>(() => {
    const resolvedScheme: 'light' | 'dark' =
      themeMode === 'system'
        ? systemScheme === 'dark'
          ? 'dark'
          : 'light'
        : themeMode;
    const isDark = resolvedScheme === 'dark';
    return {
      colors: isDark ? DARK_COLORS : LIGHT_COLORS,
      isDark,
      themeMode,
      resolvedScheme,
    };
  }, [themeMode, systemScheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
