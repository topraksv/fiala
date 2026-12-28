/** Reporting a problem. Categories are tiles, since each carries the sentence that makes
 *  reporter and owner mean one thing. Signed out, it asks an address and takes no screenshots. */

import { useState } from "react";
import { Image, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import ImagePlus from "lucide-react-native/icons/image-plus";
import Send from "lucide-react-native/icons/send";
import X from "lucide-react-native/icons/x";

import { useSession } from "../kit/auth/session";
import { isEmail } from "../kit/domain/names";
import { FEEDBACK_CATEGORIES, FEEDBACK_MESSAGE_MAX, FEEDBACK_MESSAGE_MIN, MAX_FEEDBACK_IMAGES, feedbackMessageRejection, isFeedbackCategory, type FeedbackCategory } from "../kit/domain/feedback";
import { tr } from "../i18n/tr";
import { sendFeedback, type FeedbackResult } from "../kit/services/feedback";
import { Body, Button, Card, ChoiceTile, FieldError, IconButton, Notice, Screen, SectionHeader, TextField } from "../ui/components";
import { useDirtyExitGuard } from "../kit/ui/dirty-exit";
import { radioGroupKeys } from "../kit/ui/keys";
import { navigateBack } from "../kit/ui/navigation";
import { borderWidth, density, offset, pillButton, radius, screenshot, spacing, type, useTheme } from "../ui/theme";
import { showNotice } from "../kit/ui/undo";

const loadTake = () => import("../kit/ui/photo-take").then((module) => module.default);

const REFUSED: Record<Exclude<FeedbackResult, "sent">, string> = {
  unconfigured: tr.feedback.unconfigured,
  unauthenticated: tr.feedback.unauthenticated,
  rateLimited: tr.feedback.rateLimited,
  failed: tr.feedback.failed,
};

/** The page's sentences start where its section names and its card's words do. */
const PROSE = { ...type.small, paddingHorizontal: density.list.cardPadding } as const;

/** A category's name over two lines of its sentence, so one that needs a single line is as tall as the rest. */
const TILE_HEIGHT = type.body.lineHeight + offset.tuck + 2 * (type.small.lineHeight + spacing.sm + borderWidth.selected);

/** A screen that reports something of its own (a product's wrong match) opens the form filled. */
function opening(given: { email?: string; category?: string; message?: string }): { replyTo: string; category: FeedbackCategory; message: string } {
  return { replyTo: given.email ?? "", category: isFeedbackCategory(given.category) ? given.category : "functional", message: given.message ?? "" };
}

export default function FeedbackScreen() {
  const router = useRouter();
  const signedIn = useSession((s) => s.userId != null);
  const home = signedIn ? "/settings" : "/sign-in";
  const given = opening(useLocalSearchParams<{ email?: string; category?: string; message?: string }>());
  const [replyTo, setReplyTo] = useState(given.replyTo);
  const [category, setCategory] = useState(given.category);
  const [message, setMessage] = useState(given.message);
  const [images, setImages] = useState<string[]>([]);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Said only once a send is tried, so the form does not scold while typing.
  const [attempted, setAttempted] = useState(false);
  const rejection = feedbackMessageRejection(message);
  const full = images.length >= MAX_FEEDBACK_IMAGES;
  const { allowExit } = useDirtyExitGuard(message.trim() !== "" || images.length > 0 || category !== "functional");

  const pick = async () => {
    setRefusal(null);
    try {
      const taken = await (await loadTake())("library", screenshot.edge);
      if (typeof taken !== "string") setImages((current) => [...current, taken.data]);
    } catch {
      setRefusal(tr.feedback.unreadable);
    }
  };

  const submit = async () => {
    setAttempted(true);
    if (rejection || (!signedIn && !isEmail(replyTo))) return;
    setBusy(true);
    setRefusal(null);
    const result = await sendFeedback(signedIn ? { category, message, images } : { category, message, images: [], replyTo });
    setBusy(false);
    if (result !== "sent") return setRefusal(REFUSED[result]);
    showNotice(tr.feedback.sent);
    allowExit(() => navigateBack(router, home));
  };

  return (
    <Screen back={home} title={tr.feedback.title} width="form">
      <Body muted style={PROSE}>{tr.feedback.intro}</Body>
      <SectionHeader>{tr.feedback.categoryLabel}</SectionHeader>
      <Card>
        <View role="radiogroup" {...radioGroupKeys()} accessibilityLabel={tr.feedback.categoryLabel} style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
          {FEEDBACK_CATEGORIES.map((value) => (
            <ChoiceTile
              key={value}
              layout="row"
              basis="100%"
              label={tr.feedback.category[value]}
              description={tr.feedback.categoryHint[value]}
              selected={category === value}
              minHeight={TILE_HEIGHT}
              onPress={() => setCategory(value)}
            />
          ))}
        </View>
      </Card>
      <SectionHeader>{tr.feedback.messageLabel}</SectionHeader>
      <TextField
        value={message}
        onChangeText={setMessage}
        multiline
        maxLength={FEEDBACK_MESSAGE_MAX}
        accessibilityLabel={tr.feedback.messageLabel}
        examples={tr.placeholders.feedback}
      />
      {attempted && rejection ? <FieldError text={tr.feedback.rejected[rejection](FEEDBACK_MESSAGE_MIN, message.trim().length)} /> : null}
      {signedIn ? (
        <>
          <SectionHeader description={tr.feedback.imageHint(MAX_FEEDBACK_IMAGES)}>{tr.feedback.imageTitle}</SectionHeader>
          <Shots images={images} onRemove={(at) => setImages((current) => current.filter((_, position) => position !== at))} />
          <View style={{ alignItems: "flex-start" }}>
            <Button label={tr.feedback.imageAdd} icon={ImagePlus} variant="secondary" disabled={busy || full} onPress={() => void pick()} />
          </View>
        </>
      ) : (
        <>
          <SectionHeader>{tr.feedback.replyToLabel}</SectionHeader>
          <TextField
            value={replyTo}
            onChangeText={setReplyTo}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            accessibilityLabel={tr.feedback.replyToLabel}
            placeholder={tr.placeholders.email}
          />
          {attempted && !isEmail(replyTo) ? <FieldError text={tr.auth.emailInvalid} /> : null}
        </>
      )}
      {refusal ? <Notice tone="error" text={refusal} /> : null}
      <Body muted style={{ ...PROSE, marginTop: spacing.lg }}>{signedIn ? tr.feedback.privacy : tr.feedback.privacySignedOut}</Body>
      <View style={{ alignItems: "flex-start", marginLeft: density.list.cardPadding - pillButton.padX, marginBottom: spacing.lg }}>
        <Button label={tr.legal.open} variant="ghost" size="sm" onPress={() => router.push("/privacy")} />
      </View>
      <Button label={busy ? tr.feedback.sending : tr.feedback.send} icon={Send} loading={busy} disabled={busy} onPress={() => void submit()} />
    </Screen>
  );
}

function Shots({ images, onRemove }: { images: readonly string[]; onRemove: (at: number) => void }) {
  const { palette } = useTheme();
  if (images.length === 0) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginVertical: spacing.md }}>
      {images.map((uri, at) => (
        <View key={at} style={{ alignItems: "center" }}>
          <Image
            source={{ uri }}
            accessibilityLabel={tr.feedback.imageLabel(at + 1)}
            style={{ width: screenshot.thumb, height: screenshot.thumb, borderRadius: radius.sm, backgroundColor: palette.surfaceAlt }}
          />
          <IconButton icon={X} tone="danger" label={tr.feedback.imageRemove(at + 1)} onPress={() => onRemove(at)} />
        </View>
      ))}
    </View>
  );
}
