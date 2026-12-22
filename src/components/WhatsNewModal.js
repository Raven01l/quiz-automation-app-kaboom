import React from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../AppContext';
import { CHANGELOG } from '../changelog';
import { font, makeStyles, space, useTheme } from '../theme';
import { Button } from './ui';

// "Yenilikler": opens once after an update, and any time from the Profile screen
export default function WhatsNewModal({ visible, onClose }) {
  const { tx, lang } = useApp();
  const t = useTheme();
  const s = useStyles();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View style={s.box}>
          <View style={s.head}>
            <View style={s.icon}>
              <Ionicons name="sparkles" size={22} color="#1A1033" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>{tx('new.title')}</Text>
              <Text style={s.sub}>{tx('new.sub')}</Text>
            </View>
            <Pressable onPress={onClose} accessibilityLabel={tx('new.close')} style={{ padding: 4 }}>
              <Ionicons name="close" size={24} color={t.muted} />
            </Pressable>
          </View>
          <ScrollView style={{ maxHeight: 440 }} contentContainerStyle={{ paddingBottom: space.sm }}>
            {CHANGELOG.map((v, i) => (
              <View key={v.version} style={[s.version, i > 0 && { opacity: 0.85 }]}>
                <View style={s.versionRow}>
                  <Text style={s.versionText}>{tx('new.version', { v: v.version })}</Text>
                  {i === 0 ? <Text style={s.badge}>{tx('new.latest')}</Text> : null}
                </View>
                {(v[lang] || v.tr).map((line) => (
                  <View key={line} style={s.item}>
                    <Ionicons name="checkmark-circle" size={17} color={i === 0 ? t.correct : t.muted} style={{ marginTop: 1 }} />
                    <Text style={s.itemText}>{line}</Text>
                  </View>
                ))}
              </View>
            ))}
          </ScrollView>
          <Button title={tx('new.close')} icon="rocket" onPress={onClose} style={{ marginTop: space.md }} />
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((t) => ({
  backdrop: { flex: 1, backgroundColor: 'rgba(10,6,30,0.55)', alignItems: 'center', justifyContent: 'center', padding: space.lg },
  box: { width: '100%', maxWidth: 520, backgroundColor: t.surface, borderRadius: 22, padding: space.xl, borderWidth: 1, borderColor: t.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.lg },
  icon: { width: 44, height: 44, borderRadius: 14, backgroundColor: t.gold, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-6deg' }] },
  title: { fontSize: font.large, fontWeight: '900', color: t.text },
  sub: { fontSize: font.small, color: t.muted, marginTop: 2 },
  version: { marginBottom: space.lg },
  versionRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm },
  versionText: { fontWeight: '900', color: t.text, fontSize: font.medium },
  badge: { backgroundColor: t.accent, color: '#fff', fontWeight: '900', fontSize: 11, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  item: { flexDirection: 'row', gap: space.sm, marginBottom: 7 },
  itemText: { flex: 1, color: t.text, fontSize: font.body, lineHeight: 20 },
}));
