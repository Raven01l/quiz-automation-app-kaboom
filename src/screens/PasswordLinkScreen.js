import React, { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../AppContext';
import { Button, Card, Logo } from '../components/ui';
import { font, makeStyles, space, useTheme } from '../theme';
import { checkPassword } from '../utils';
import { Field, LangSwitch } from './AuthScreen';

// Opened from the emailed link (web version). Steps: confirm email → new password → done.
export default function PasswordLinkScreen() {
  const { pwLink, openPasswordLink, finishPasswordChange, closePasswordLink, tx, lang, setLang } = useApp();
  const t = useTheme();
  const s = useStyles();
  const [step, setStep] = useState('email'); // email | password | done | failed
  const [email, setEmail] = useState(pwLink?.email || '');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pw = checkPassword(next);

  async function verify() {
    setError('');
    setBusy(true);
    const err = await openPasswordLink(email);
    setBusy(false);
    if (!err) setStep('password');
    else if (err === tx('pw.errUsed') || err === tx('pw.errExpired')) {
      setError(err);
      setStep('failed');
    } else setError(err);
  }

  async function save() {
    setError('');
    setBusy(true);
    const err = await finishPasswordChange(next, again);
    setBusy(false);
    if (!err) setStep('done');
    else if (err === tx('pw.errUsed') || err === tx('pw.errExpired')) {
      setError(err);
      setStep('failed');
    } else setError(err);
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
            <Ionicons name={step === 'done' ? 'checkmark-circle' : step === 'failed' ? 'close-circle' : 'shield-checkmark'} size={26} color={step === 'done' ? t.correct : step === 'failed' ? t.wrong : t.accentStrong} />
            <Text style={s.title}>{tx(step === 'done' ? 'pw.doneTitle' : step === 'failed' ? 'pw.failTitle' : 'pw.linkTitle')}</Text>
          </View>

          {step === 'email' ? (
            <>
              <Text style={s.text}>{tx('pw.confirmEmail')}</Text>
              <Field label={tx('auth.email')} value={email} onChange={setEmail} placeholder={tx('auth.emailPh')} keyboard="email-address" />
            </>
          ) : null}

          {step === 'password' ? (
            <>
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

          {step === 'done' ? <Text style={s.text}>{tx('pw.doneText')}</Text> : null}
          {step === 'failed' ? <Text style={s.text}>{tx('pw.failText')}</Text> : null}

          {error ? (
            <View style={s.error}>
              <Ionicons name="alert-circle" size={18} color={t.wrong} />
              <Text style={s.errorText}>{error}</Text>
            </View>
          ) : null}

          {step === 'email' ? <Button title={tx('pw.continue')} onPress={verify} disabled={busy || !email} /> : null}
          {step === 'password' ? <Button title={tx('prof.update')} onPress={save} disabled={busy || !pw.valid || next !== again} /> : null}
          {step === 'done' || step === 'failed' ? <Button title={tx('pw.toApp')} onPress={closePasswordLink} /> : null}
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
  rule: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 3 },
  ruleText: { fontSize: font.small },
  error: { flexDirection: 'row', gap: 6, backgroundColor: t.wrongSoft, padding: space.md, borderRadius: 12, marginBottom: space.md },
  errorText: { flex: 1, color: t.wrong, fontSize: font.small, fontWeight: '600' },
}));
