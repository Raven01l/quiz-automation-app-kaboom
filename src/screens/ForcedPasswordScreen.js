import React, { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../AppContext';
import { Button, Card, Logo } from '../components/ui';
import { font, makeStyles, space, useTheme } from '../theme';
import { checkPassword, maskEmail } from '../utils';
import { Field, LangSwitch } from './AuthScreen';

// The reset email opens Firebase's own page, which only asks for 6 characters and doesn't know our
// password history. So at the next sign-in the app checks the new password; if it is one of the
// last 5 (ISO 27002) or breaks the app's rules, the user chooses another one here before going on.
export default function ForcedPasswordScreen() {
  const { user, mustChangePw, setForcedPassword, closeForcedPassword, logOut, tx, lang, setLang } = useApp();
  const t = useTheme();
  const s = useStyles();
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const pw = checkPassword(next);

  async function save() {
    setError('');
    setBusy(true);
    const err = await setForcedPassword(next, again);
    setBusy(false);
    if (err) setError(err);
    else setDone(true);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView contentContainerStyle={s.wrap} keyboardShouldPersistTaps="handled">
        <View style={s.langRow}>
          <LangSwitch lang={lang} setLang={setLang} tx={tx} />
        </View>
        <View style={{ alignItems: 'center', marginBottom: space.xl }}>
          <Logo />
        </View>
        <Card style={s.form}>
          <View style={s.head}>
            <Ionicons name={done ? 'checkmark-circle' : 'shield-checkmark'} size={26} color={done ? t.correct : t.accentStrong} />
            <Text style={s.title}>{tx(done ? 'pw.doneTitle' : 'force.title')}</Text>
          </View>

          {done ? (
            <Text style={s.text}>{tx('force.doneText')}</Text>
          ) : (
            <>
              {user?.email ? <Text style={s.account}>{tx('link.account', { e: maskEmail(user.email) })}</Text> : null}
              <Text style={s.text}>{tx(mustChangePw === 'rules' ? 'force.rulesText' : 'force.recentText')}</Text>
              <Field label={tx('prof.new')} value={next} onChange={setNext} placeholder={tx('prof.new')} secure />
              <Field label={tx('pw.again')} value={again} onChange={setAgain} placeholder={tx('pw.again')} secure />
              <View style={{ marginBottom: space.md }}>
                {pw.rules.map((r) => (
                  <Rule key={r.key} ok={r.ok} text={tx(r.key)} />
                ))}
                <Rule ok={!!again && again === next} text={tx('pw.ruleMatch')} />
                <Rule info text={tx('pw.ruleRecent')} />
              </View>
            </>
          )}

          {error ? (
            <View style={s.error}>
              <Ionicons name="alert-circle" size={18} color={t.wrong} />
              <Text style={s.errorText}>{error}</Text>
            </View>
          ) : null}

          {done ? (
            <Button title={tx('link.continue')} icon="arrow-forward" onPress={closeForcedPassword} />
          ) : (
            <>
              <Button title={tx('prof.update')} onPress={save} disabled={busy || !pw.valid || next !== again} />
              <Button title={tx('force.logOut')} variant="secondary" onPress={logOut} style={{ marginTop: space.sm }} />
            </>
          )}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

function Rule({ ok, text, info }) {
  const t = useTheme();
  const s = useStyles();
  const color = info ? t.muted : ok ? t.correct : t.muted;
  return (
    <View style={s.rule}>
      <Ionicons name={info ? 'information-circle-outline' : ok ? 'checkmark-circle' : 'ellipse-outline'} size={16} color={color} />
      <Text style={[s.ruleText, { color }]}>{text}</Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  wrap: { flexGrow: 1, justifyContent: 'center', padding: space.lg },
  langRow: { width: '100%', maxWidth: 420, alignSelf: 'center', alignItems: 'flex-end', marginBottom: space.md },
  form: { width: '100%', maxWidth: 420, alignSelf: 'center', padding: space.xl },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.md },
  title: { fontSize: font.large, fontWeight: '900', color: t.text, flex: 1 },
  text: { color: t.muted, fontSize: font.body, lineHeight: 20, marginBottom: space.lg },
  account: { color: t.text, fontWeight: '800', fontSize: font.body, marginBottom: space.sm },
  rule: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 3 },
  ruleText: { fontSize: font.small },
  error: { flexDirection: 'row', gap: 6, backgroundColor: t.wrongSoft, padding: space.md, borderRadius: 12, marginBottom: space.md },
  errorText: { flex: 1, color: t.wrong, fontSize: font.small, fontWeight: '600' },
}));
