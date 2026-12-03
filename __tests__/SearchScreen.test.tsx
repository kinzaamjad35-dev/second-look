/** Search screen: typing filters demo shots and shows highlighted matches. */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return {
    SafeAreaView: View,
    SafeAreaProvider: View,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    useSafeAreaFrame: () => ({ x: 0, y: 0, width: 390, height: 844 }),
  };
});

import SearchScreen from '@/src/app/(tabs)/search';
import { DEMO_SHOTS } from '@/src/features/library/demoShots';

describe('SearchScreen', () => {
  it('shows a prompt before typing', async () => {
    const { getByText } = await render(<SearchScreen />);
    expect(getByText('Type to dig something up.')).toBeTruthy();
    expect(getByText(`Demo · ${DEMO_SHOTS.length} shots searchable`)).toBeTruthy();
  });

  it('shows matching results for a query', async () => {
    const { getByLabelText, getByText } = await render(<SearchScreen />);
    await fireEvent.changeText(getByLabelText('Search your screenshots'), 'festival');
    expect(getByText('Demo · 1 result')).toBeTruthy();
  });

  it('shows an empty state when nothing matches', async () => {
    const { getByLabelText, getByText } = await render(<SearchScreen />);
    await fireEvent.changeText(getByLabelText('Search your screenshots'), 'qqqzzzxxx');
    expect(getByText('Nothing found.')).toBeTruthy();
  });
});
