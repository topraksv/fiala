import { Fragment, memo, useEffect, useRef, useState, type Ref } from "react";
import { StyleSheet, Text, View, type TextInputInstance } from "react-native";
import CloudOff from "lucide-react-native/icons/cloud-off";
import { useRouter } from "expo-router";

import { isValidNewPassword, useSession } from "../../kit/auth/session";
import { isEmail } from "../../kit/domain/names";
import { tr } from "../../i18n/tr";
import { heldInvite } from "../../sync/sharing";
import { Body, Button, Card, CODE_LENGTH, CodeField, EMAIL_FIELD, Notice, Screen, TextField } from "../../ui/components";
import { Leave, appConfirm } from "../../kit/ui/dialog";
import { LegalConsentControl, LegalNoticeSheet } from "../../kit/ui/legal-notice";
import { BrandMark } from "../../ui/brand";
import { JOURNEY } from "../../parts/screen-parts";
import { authHero, controlSize, iconSize, iconStroke, maxFontScale, motion, radius, spacing, type, useTheme, weight } from "../../ui/theme";

/** `confirm` and `reset` take the code the e-mail of `signUp` and `forgot` carries. */
type Mode = "signIn" | "signUp" | "forgot" | "confirm" | "reset";

/** What each mode says, which fields it asks for, what its password must be, and where its second link goes. */
const MODE: Record<
  Mode,
  { heading: string; subtitle: (email: string) => string; action: string; other: string; otherMode: Mode; email: boolean; code: boolean; password: "current" | "new" | null }
> = {
  signIn: { heading: tr.auth.signInTitle, subtitle: () => tr.auth.signInSubtitle, action: tr.auth.signIn, other: tr.auth.toSignUp, otherMode: "signUp", email: true, code: false, password: "current" },
  signUp: { heading: tr.auth.signUpTitle, subtitle: () => tr.auth.signUpSubtitle, action: tr.auth.signUpTitle, other: tr.auth.toSignIn, otherMode: "signIn", email: true, code: false, password: "new" },
  forgot: { heading: tr.auth.forgotTitle, subtitle: () => tr.auth.forgotSubtitle, action: tr.auth.sendResetCode, other: tr.auth.backToSignIn, otherMode: "signIn", email: true, code: false, password: null },
  confirm: { heading: tr.auth.confirmTitle, subtitle: tr.auth.confirmSubtitle, action: tr.auth.confirmAction, other: tr.auth.backToSignIn, otherMode: "signIn", email: false, code: true, password: null },
  reset: { heading: tr.auth.resetTitle, subtitle: tr.auth.resetSubtitle, action: tr.auth.resetSave, other: tr.auth.backToSignIn, otherMode: "signIn", email: false, code: true, password: "new" },
};

const passwordReady = (kind: "current" | "new" | null, password: string) => (kind === "new" ? isValidNewPassword(password) : kind === null || password !== "");
const codeReady = (code: string) => new RegExp(`^\\d{${CODE_LENGTH}}$`).test(code);

/** The app's three steps (`JOURNEY`), the first one lit. Its words are capped: under a tile that does not scale, the largest text size breaks them mid-way. */
function Journey() {
  const { palette } = useTheme();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={JOURNEY.map((step) => step.label).join(", ")}
      style={{ flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, marginTop: spacing.lg }}
    >
      {JOURNEY.map(({ Icon, label }, at) => (
        <Fragment key={label}>
          {at > 0 ? <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: palette.controlBorder, marginTop: controlSize.compact / 2 }} /> : null}
          <View style={{ alignItems: "center", gap: spacing.xs }}>
            <View style={{ width: controlSize.compact, height: controlSize.compact, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: at === 0 ? palette.primary : palette.surfaceAlt }}>
              <Icon accessible={false} size={iconSize.control} strokeWidth={iconStroke.regular} color={at === 0 ? palette.onPrimary : palette.textSecondary} />
            </View>
            <Text maxFontSizeMultiplier={maxFontScale.measuredBox} style={[type.small, { color: at === 0 ? palette.text : palette.textSecondary, fontWeight: at === 0 ? weight.semibold : weight.regular }]}>{label}</Text>
          </View>
        </Fragment>
      ))}
    </View>
  );
}

type Outcome = { tone: "error" | "success"; text: string };

/** Under a failure, which may be ours: the report needs no account. */
function ReportProblem({ outcome, email }: { outcome: Outcome | null; email: string }) {
  const router = useRouter();
  if (outcome?.tone !== "error") return null;
  return (
    <View style={{ alignItems: "flex-start", marginBottom: spacing.md }}>
      <Button label={tr.auth.reportProblem} variant="ghost" size="sm" onPress={() => router.push({ pathname: "/feedback", params: { email: email.trim() } })} />
    </View>
  );
}

/** What the mode's request answered, and the mode it leads to; no outcome and no mode is a session, which the layout's guard takes from here. */
async function attempt(mode: Mode, email: string, password: string, code: string): Promise<{ outcome: Outcome | null; next?: Mode }> {
  const { signIn, signUp, requestPasswordReset, confirmSignUp, resetPassword, resendSignUpCode } = useSession.getState();
  const failed = (text: string | null) => ({ outcome: text ? { tone: "error" as const, text } : null });
  if (mode === "signIn") {
    let error = await signIn(email, password);
    // Whoever holds the device may give up what its last account never sent, once told what goes.
    if (error === tr.auth.errOtherAccountPending && (await appConfirm(tr.auth.takeOverTitle, tr.auth.takeOverBody, tr.auth.takeOverConfirm))) error = await signIn(email, password, { takeOver: true });
    if (error !== tr.auth.errEmailNotConfirmed) return failed(error);
    // An account never confirmed is one code away, not a dead end. A resend
    // refused for coming too soon leaves the code already mailed to type.
    const resent = await resendSignUpCode(email);
    return !resent || resent === tr.auth.errRateLimit ? { outcome: null, next: "confirm" } : failed(resent);
  }
  if (mode === "forgot") {
    const error = await requestPasswordReset(email);
    return error ? failed(error) : { outcome: null, next: "reset" };
  }
  if (mode === "confirm") return failed(await confirmSignUp(email, code));
  if (mode === "reset") {
    const error = await resetPassword(email, code, password);
    return failed(error ?? (await signIn(email, password)));
  }
  const result = await signUp(email, password);
  if (result.status === "error") return failed(result.message);
  return result.status === "confirmation-required" ? { outcome: null, next: "confirm" } : { outcome: null };
}

/** Memoised, since every keystroke re-renders its parent. */
const Greeting = memo(function Greeting({ journey }: { journey: boolean }) {
  const { palette } = useTheme();
  return (
    <View style={{ paddingTop: spacing.xl, marginBottom: spacing.lg }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.sm }}>
        <BrandMark height={authHero.mark} />
        <Text accessibilityRole="header" aria-level={1} style={[type.display, { flex: 1, minWidth: 0, color: palette.textStrong }]}>
          {tr.auth.welcomeTitle}
        </Text>
      </View>
      <Body muted>{tr.auth.welcomeBody}</Body>
      {/* Decoration, and the first thing to go when the form grows: a phone
          has to reach the button without scrolling. */}
      {journey ? <Journey /> : null}
    </View>
  );
});

function OfflineNote() {
  const { palette } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm, marginTop: spacing.sm }}>
      <CloudOff accessible={false} size={iconSize.compact} color={palette.textSecondary} />
      <Text style={[type.small, { color: palette.textSecondary, textAlign: "center", flexShrink: 1 }]}>{tr.auth.offlineNote}</Text>
    </View>
  );
}

/**
 * A web invitation waits for the sign-in. Saying so keeps the person from
 * going to the app for it, which would ask for the link again.
 */
function InviteWaiting() {
  const [invited, setInvited] = useState(false);
  useEffect(() => void heldInvite().then((token) => setInvited(token != null)), []);
  return invited ? <Notice tone="success" text={tr.sharing.inviteWaiting} /> : null;
}

/** The address, which is the last field only when a reset code is all that is asked for. */
function EmailField({ value, onChangeText, last, onSubmit, onNext }: { value: string; onChangeText: (value: string) => void; last: boolean; onSubmit: () => void; onNext: () => void }) {
  // Said once the field is left: the tick answers while the address is being typed.
  const [left, setLeft] = useState(false);
  const leaving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(leaving.current), []);
  return (
    <TextField
      label={tr.auth.email}
      value={value}
      onChangeText={onChangeText}
      {...EMAIL_FIELD}
      suggest="email"
      onFocus={() => {
        clearTimeout(leaving.current);
        setLeft(false);
      }}
      // Once the press that left it is over: the error's line moves what stands below.
      onBlur={() => {
        leaving.current = setTimeout(() => setLeft(true), motion.standard);
      }}
      returnKeyType={last ? "send" : "next"}
      onSubmitEditing={last ? onSubmit : onNext}
      error={left && value.trim() !== "" && !isEmail(value) ? tr.auth.emailInvalid : null}
      style={{ marginBottom: spacing.md }}
    />
  );
}

/** Sign-up's password is a new one, weighed as it is typed; sign-in's is only the one already set. */
function PasswordField({ ref, label, creating, value, onChangeText, onSubmit }: { ref: Ref<TextInputInstance>; label: string; creating: boolean; value: string; onChangeText: (value: string) => void; onSubmit: () => void }) {
  return (
    <TextField
      ref={ref}
      label={label}
      value={value}
      onChangeText={onChangeText}
      secure
      strength={creating}
      autoCapitalize="none"
      autoComplete={creating ? "new-password" : "current-password"}
      textContentType={creating ? "newPassword" : "password"}
      returnKeyType="go"
      onSubmitEditing={onSubmit}
      style={{ marginBottom: spacing.md }}
    />
  );
}

function ModeLinks({ mode, busy, onSwitch, onResend }: { mode: Mode; busy: boolean; onSwitch: (next: Mode) => void; onResend: () => void }) {
  const { other, otherMode } = MODE[mode];
  return (
    <View style={{ alignItems: "center", marginTop: spacing.sm }}>
      {MODE[mode].code ? <Button label={tr.auth.resendCode} variant="ghost" size="sm" onPress={onResend} disabled={busy} /> : null}
      {/* The way to an account first: someone new looks for it, someone locked out reads on. */}
      <Button label={other} variant="ghost" size="sm" onPress={() => onSwitch(otherMode)} disabled={busy} />
      {mode === "signIn" ? <Button label={tr.auth.forgotPassword} variant="ghost" size="sm" onPress={() => onSwitch("forgot")} disabled={busy} /> : null}
    </View>
  );
}

/** Sign-in: one card in five modes on one skeleton, the notice opened over the form.
 *  Success needs no navigation: the root layout's guard swaps this screen out. */
export default function SignInScreen() {
  const { palette } = useTheme();
  const [mode, setMode] = useState<Mode>("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  // `busy` lands with the next render; a second tap before it would start a second request, and could open the takeover dialog twice.
  const working = useRef(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [consented, setConsented] = useState(false);
  /** Only after a refused press: the form does not scold while it is being filled. */
  const [consentRefused, setConsentRefused] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const passwordRef = useRef<TextInputInstance>(null);

  const text = MODE[mode];
  // Consent is kept out of `formReady`, so the button stays pressable while it
  // is all that is missing, and pressing it says so; a greyed button never does.
  // A code is read as typed, since a whole one is sent before its state lands.
  const readyWith = (typed: string) => isEmail(email) && (!text.code || codeReady(typed)) && passwordReady(text.password, password) && !busy;
  const formReady = readyWith(code);

  const submit = async (typedCode = code) => {
    if (working.current || !readyWith(typedCode) || (mode === "signUp" && !consented)) return;
    working.current = true;
    setBusy(true);
    setOutcome(null);
    const answered = await attempt(mode, email.trim(), password, typedCode).catch((): { outcome: Outcome; next?: Mode } => ({ outcome: { tone: "error", text: tr.auth.errGeneric } }));
    working.current = false;
    setBusy(false);
    setOutcome(answered.outcome);
    // A wrong code is of no more use, and a new one typed or pasted after it would be cut back to it.
    if (answered.outcome?.text === tr.auth.errCode) setCode("");
    if (answered.next) {
      setMode(answered.next);
      setCode("");
      // The reset step asks for a new password; the one typed to sign in is not it.
      if (answered.next === "reset") setPassword("");
    }
  };
  /** A whole code goes at once where it is all that is asked, and else hands over to the password: the step after autofill is the app's. */
  const typeCode = (typed: string) => {
    setCode(typed);
    if (outcome?.tone === "error") setOutcome(null);
    if (!codeReady(typed)) return;
    if (mode === "confirm") void submit(typed);
    else passwordRef.current?.focus();
  };
  const resend = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    const { resendSignUpCode, requestPasswordReset } = useSession.getState();
    const error = await (mode === "confirm" ? resendSignUpCode : requestPasswordReset)(email.trim()).catch(() => tr.auth.errGeneric);
    working.current = false;
    setBusy(false);
    // Refused, no new code left: the one already mailed is still the one to type.
    if (!error) setCode("");
    setOutcome(error ? { tone: "error", text: error } : { tone: "success", text: tr.auth.codeResent });
  };
  const press = () => {
    if (mode === "signUp" && !consented) setConsentRefused(true);
    else void submit();
  };
  /** Consent belongs to the attempt that was made, not to the session. */
  const switchTo = (next: Mode) => {
    setMode(next);
    setOutcome(null);
    setPassword("");
    setCode("");
    setConsented(false);
    setConsentRefused(false);
  };
  const accept = () => {
    setConsented(true);
    setConsentRefused(false);
    setNoticeOpen(false);
  };
  const edit = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    if (outcome?.tone === "error") setOutcome(null);
  };

  return (
    <Screen width="focus">
      {/* Top-aligned, not centred: centring re-laid the column on every change
          in the card's height, and the mark drifted with each mode. */}
      <Greeting journey={mode === "signIn"} />
      <InviteWaiting />
      <Card>
        <Text accessibilityRole="header" aria-level={2} style={[type.sectionTitle, { color: palette.textStrong, marginBottom: spacing.xs }]}>{text.heading}</Text>
        <Body muted style={{ marginBottom: spacing.lg }}>{text.subtitle(email.trim())}</Body>
        {text.email ? (
          <EmailField value={email} onChangeText={edit(setEmail)} last={text.password === null} onSubmit={press} onNext={() => passwordRef.current?.focus()} />
        ) : null}
        {text.code ? <CodeField label={tr.auth.code} value={code} onChangeText={typeCode} autoFocus returnKeyType="go" onSubmitEditing={press} style={{ marginBottom: spacing.md }} /> : null}
        {text.password ? (
          <PasswordField ref={passwordRef} label={mode === "reset" ? tr.auth.newPassword : tr.auth.password} creating={text.password === "new"} value={password} onChangeText={edit(setPassword)} onSubmit={press} />
        ) : null}
        {outcome ? <Notice {...outcome} /> : null}
        <ReportProblem outcome={outcome} email={email} />
        {/* Before the account exists, not after: creating one is when an
            address starts being held on servers abroad. */}
        {mode === "signUp" ? (
          <>
            <Body muted style={{ ...type.small, marginBottom: spacing.sm }}>{tr.legal.signUpNotice}</Body>
            <LegalConsentControl consented={consented} onOpen={() => setNoticeOpen(true)} invalid={consentRefused && !consented} />
          </>
        ) : null}
        <Button label={text.action} loading={busy} disabled={!formReady} onPress={press} />
        <ModeLinks mode={mode} busy={busy} onSwitch={switchTo} onResend={() => void resend()} />
        <OfflineNote />
      </Card>
      <Leave>
        {noticeOpen ? (
          <LegalNoticeSheet
            onClose={() => setNoticeOpen(false)}
            // Only sign-up accepts; opened from anywhere else it is a document to read.
            onAccept={mode === "signUp" ? accept : undefined}
          />
        ) : null}
      </Leave>
    </Screen>
  );
}
