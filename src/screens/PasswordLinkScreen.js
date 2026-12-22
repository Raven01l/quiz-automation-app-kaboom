import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../AppContext';
import { Button, Card, Logo } from '../components/ui';
import { font, makeStyles, space, useTheme } from '../theme';
import { checkPassword, maskEmail } from '../utils';
import { Field, LangSwitch } from './AuthScreen';

// Opened from a password reset email (web version). Used by "Şifremi unuttum", by the button on a
// paused device and by the password change in Profile. Steps: check the link → new password → done.
// Week-11 feedback: the account's address is only shown masked (pa*****@gmail.com).
export default function PasswordLinkScreen() {
  const { checkResetLink, finishPasswordChange, closePasswordLink, tx, lang, setLang } = useApp();
  const t = useTheme();
  const s = useStyles();
  const [step, setStep] = useState('checking'); // checking | password | done | failed
  const [email, setEmail] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pw = checkPassword(next);

  // Is the code real, unused and under 1 hour old?
  useEffect(() => {
    checkResetLink().then((res) => {
      if (res.error) {
        setError(res.error);
        setStep('failed');
      } else {
        setEmail(res.email);
        setStep('password');
      }
    });
  }, []);

  async function save() {
    setError('');
    setBusy(true);
    const err = await finishPasswordChange(email, next, again);
    setBusy(false);
    if (!err) setStep('done');
    else if (err === tx('pw.errUsed') || err === tx('pw.errExpired')) {
      setError(err);
      setStep('failed');
    } else setError(err);
  }

  const title = step === 'done' ? 'pw.doneTitle' : step === 'failed' ? 'pw.failTitle' : 'link.resetTitle';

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
            <Ionicons name={step === 'done' ? 'checkmark-circle' : step === 'failed' ? 'close-circle' : 'shield-checkmark'} size={26} color={step === 'done' ? t.correct : step === 'failed' ? t.wrong : t.accentStrong} />
            <Text style={s.title}>{tx(title)}</Text>
          </View>

          {step === 'checking' ? (
            <View style={{ alignItems: 'center', gap: space.md, paddingVertical: space.lg }}>
              <ActivityIndicator color={t.accent} />
              <Text style={s.text}>{tx('link.checking')}</Text>
            </View>
          ) : null}

          {step === 'password' ? (
            <>
              <Text style={s.account}>{tx('link.account', { e: maskEmail(email) })}</Text>
              <Text style={s.text}>{tx('pw.chooseNew')}</Text>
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
          ) : null}

          {step === 'done' ? <Text style={s.text}>{tx('link.doneText')}</Text> : null}
          {step === 'failed' ? <Text style={s.text}>{tx('pw.failText')}</Text> : null}

          {error ? (
            <View style={s.error}>
              <Ionicons name="alert-circle" size={18} color={t.wrong} />
              <Text style={s.errorText}>{error}</Text>
            </View>
          ) : null}

          {step === 'password' ? <Button title={tx('prof.update')} onPress={save} disabled={busy || !pw.valid || next !== again} /> : null}
          {step === 'done' ? <Button title={tx('link.continue')} icon="arrow-forward" onPress={closePasswordLink} /> : null}
          {step === 'failed' ? <Button title={tx('pw.toApp')} onPress={closePasswordLink} /> : null}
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
