import { useRouter } from 'expo-router'
import { StyleSheet, View } from 'react-native'

import { Button } from '@/components/button'
import { Icons, type IconComponent } from '@/components/icons'
import { Screen, TopBar } from '@/components/screen'
import { Sub, Title } from '@/components/text'
import { Tile } from '@/components/tiles'

/** What a page that needs Settlr Pro shows on Free. */
export function ProPage({ icon, title, body }: { icon: IconComponent; title: string; body: string }) {
  const router = useRouter()
  return (
    <Screen
      footer={
        <Button wide icon={Icons.spark} onPress={() => router.push('/pro')}>
          See Settlr Pro
        </Button>
      }
    >
      <TopBar />
      <View style={styles.body}>
        <Tile hue="violet" size={76} radius={26} icon={icon} iconSize={36} />
        <Title align="center" style={{ marginTop: 18 }}>
          {title}
        </Title>
        <Sub size={15} lineHeight={22} align="center" style={{ marginTop: 8 }}>
          {body}
        </Sub>
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({ body: { alignItems: 'center', paddingHorizontal: 28, paddingTop: 48 } })
