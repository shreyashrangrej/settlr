import { useRef, useState } from 'react'
import { Animated, Image, PanResponder, StyleSheet, View, type GestureResponderEvent } from 'react-native'

import { pinch, settle, type View2D } from '@/lib/zoom'

/** A photo to look at closely: pinch to zoom, drag to move, double tap to jump in and out. */
export function ZoomImage({ uri, label, onError }: { uri: string; label: string; onError: () => void }) {
  const scale = useRef(new Animated.Value(1)).current
  const x = useRef(new Animated.Value(0)).current
  const y = useRef(new Animated.Value(0)).current
  const [box, setBox] = useState({ width: 0, height: 0 })
  const size = useRef(box)
  size.current = box

  const pan = useRef(
    (() => {
      let now: View2D = { scale: 1, x: 0, y: 0 }
      let start = now
      let apart = 0
      let lastTap = 0
      const show = (next: View2D, animated = false) => {
        now = next
        if (animated) {
          Animated.parallel(
            ([[scale, next.scale], [x, next.x], [y, next.y]] as const).map(([value, toValue]) =>
              Animated.spring(value, { toValue, useNativeDriver: false, overshootClamping: true }),
            ),
          ).start()
          return
        }
        scale.setValue(next.scale)
        x.setValue(next.x)
        y.setValue(next.y)
      }
      const distance = (e: GestureResponderEvent) => {
        const [a, b] = e.nativeEvent.touches
        return a && b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0
      }
      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          start = now
          apart = distance(e)
        },
        onPanResponderMove: (e, g) => {
          const gap = distance(e)
          if (gap && !apart) {
            // The second finger came down.
            apart = gap
            start = now
            return
          }
          if (gap) show(pinch(start, gap / apart))
          else if (!apart) show({ ...start, x: start.x + g.dx, y: start.y + g.dy })
        },
        onPanResponderRelease: (_, g) => {
          const tap = Math.abs(g.dx) < 8 && Math.abs(g.dy) < 8 && !apart
          const at = Date.now()
          if (tap && at - lastTap < 300) {
            show(now.scale > 1 ? { scale: 1, x: 0, y: 0 } : { scale: 2.5, x: 0, y: 0 }, true)
            lastTap = 0
          } else {
            if (tap) lastTap = at
            show(settle(now, size.current), true)
          }
          apart = 0
        },
      })
    })(),
  ).current

  return (
    <View style={styles.frame} onLayout={(e) => setBox(e.nativeEvent.layout)} {...pan.panHandlers}>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: x }, { translateY: y }, { scale }] }]}>
        <Image source={{ uri }} accessibilityLabel={label} resizeMode="contain" onError={onError} style={styles.image} />
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { flex: 1, overflow: 'hidden' },
  image: { flex: 1, margin: 12 },
})
