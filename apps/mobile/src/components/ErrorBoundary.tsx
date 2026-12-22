import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LIGHT_COLORS, RADII, SPACING } from '../theme/tokens';

type Props = {
  children: React.ReactNode;
  title: string;
  body: string;
  retryLabel: string;
};

type State = { hasError: boolean };

/**
 * Last-resort boundary so a render crash shows a recoverable screen
 * instead of a blank app. No error details or user data leave the device.
 */
export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(): void {
    // Intentionally no logging of error contents: they may embed user data.
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <View style={styles.container}>
        <Text style={styles.title}>{this.props.title}</Text>
        <Text style={styles.body}>{this.props.body}</Text>
        <Pressable
          style={styles.retryButton}
          onPress={this.handleRetry}
          accessibilityRole="button"
          accessibilityLabel={this.props.retryLabel}
        >
          <Text style={styles.retryText}>{this.props.retryLabel}</Text>
        </Pressable>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xxl,
    backgroundColor: LIGHT_COLORS.bgCanvas,
    gap: SPACING.md,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: LIGHT_COLORS.statusOver,
    textAlign: 'center',
  },
  body: {
    fontSize: 14,
    color: LIGHT_COLORS.textSecondary,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: SPACING.sm,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
    borderRadius: RADII.md,
    backgroundColor: LIGHT_COLORS.brandPrimary,
  },
  retryText: {
    color: LIGHT_COLORS.textInverse,
    fontWeight: '600',
    fontSize: 15,
  },
});
