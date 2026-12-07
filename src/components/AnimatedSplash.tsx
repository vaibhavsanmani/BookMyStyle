import { useEffect, useRef } from 'react';
import { Animated, Easing, StatusBar, StyleSheet, Text, View } from 'react-native';

/*
 * Animated startup screen: crimson background, logo rises in, tagline fades in,
 * a thin line draws out, then the whole screen fades away and onFinish() runs.
 * Uses only React Native's Animated (native driver), no extra packages.
 */

const BG = '#BA0034';

export default function AnimatedSplash({
  onFinish,
  holdMs = 900, // how long to stay on screen after the intro finishes
}: {
  onFinish: () => void;
  holdMs?: number;
}) {
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const logoY = useRef(new Animated.Value(18)).current;
  const logoScale = useRef(new Animated.Value(0.92)).current;
  const tagOpacity = useRef(new Animated.Value(0)).current;
  const tagY = useRef(new Animated.Value(10)).current;
  const lineScale = useRef(new Animated.Value(0)).current;
  const screenOpacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const intro = Animated.sequence([
      // 1. logo rises in with a soft spring
      Animated.parallel([
        Animated.timing(logoOpacity, { toValue: 1, duration: 450, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(logoY, { toValue: 0, duration: 550, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.spring(logoScale, { toValue: 1, friction: 6, tension: 60, useNativeDriver: true }),
      ]),
      // 2. tagline slides up, divider draws out from the centre
      Animated.parallel([
        Animated.timing(tagOpacity, { toValue: 1, duration: 400, useNativeDriver: true }),
        Animated.timing(tagY, { toValue: 0, duration: 400, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(lineScale, { toValue: 1, duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]),
      Animated.delay(holdMs),
      // 3. fade the whole screen away
      Animated.timing(screenOpacity, { toValue: 0, duration: 350, useNativeDriver: true }),
    ]);

    intro.start(({ finished }) => {
      if (finished) onFinish();
    });
    return () => intro.stop();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, { opacity: screenOpacity }]} pointerEvents="auto">
      <StatusBar barStyle="light-content" />
      <View style={styles.center}>
        <Animated.Text
          style={[
            styles.logo,
            { opacity: logoOpacity, transform: [{ translateY: logoY }, { scale: logoScale }] },
          ]}
        >
          BookMyStyle
        </Animated.Text>

        <Animated.Text style={[styles.tagline, { opacity: tagOpacity, transform: [{ translateY: tagY }] }]}>
          India's 5-Second Salon App
        </Animated.Text>

        <Animated.View style={[styles.line, { transform: [{ scaleX: lineScale }] }]} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: BG,
    zIndex: 9999,
    elevation: 9999,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  logo: {
    color: '#FFFFFF',
    fontSize: 46,
    fontWeight: '800',
    letterSpacing: -1.5,
  },
  tagline: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '500',
    marginTop: 6,
  },
  line: {
    width: 180,
    height: 1,
    marginTop: 24,
    backgroundColor: 'rgba(255,255,255,0.45)',
  },
});