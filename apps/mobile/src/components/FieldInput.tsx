import { Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { asOptions } from "../lib/intake";
import { colors } from "../theme";
import type { FormField, IntakeValue } from "../types";

type Props = {
  field: FormField;
  value: IntakeValue | undefined;
  editable: boolean;
  onChange: (value: IntakeValue) => void;
};

export function FieldInput({ field, value, editable, onChange }: Props) {
  if (field.field_type === "boolean") {
    return (
      <View style={styles.switchRow}>
        <Switch
          value={value === true}
          disabled={!editable}
          onValueChange={(next) => onChange(next)}
        />
      </View>
    );
  }

  if (field.field_type === "select") {
    const options = asOptions(field.options);
    const selected = Array.isArray(value) ? value : typeof value === "string" && value ? [value] : [];
    return (
      <View style={styles.options}>
        {options.length === 0 ? (
          <Text style={styles.empty}>No choices yet.</Text>
        ) : (
          options.map((option) => {
            const on = selected.includes(option);
            return (
              <Pressable
                key={option}
                disabled={!editable}
                onPress={() => {
                  if (field.multiple) {
                    onChange(on ? selected.filter((item) => item !== option) : [...selected, option]);
                    return;
                  }
                  onChange(option);
                }}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{option}</Text>
              </Pressable>
            );
          })
        )}
      </View>
    );
  }

  const text = typeof value === "string" ? value : "";
  return (
    <TextInput
      value={text}
      editable={editable}
      onChangeText={onChange}
      multiline={field.field_type === "textarea"}
      keyboardType={keyboardFor(field.field_type)}
      autoCapitalize={field.field_type === "email" ? "none" : "sentences"}
      autoCorrect={field.field_type !== "email"}
      placeholder={field.field_type === "date" ? "YYYY-MM-DD" : ""}
      placeholderTextColor={colors.muted}
      style={[styles.input, field.field_type === "textarea" && styles.textarea]}
    />
  );
}

function keyboardFor(type: FormField["field_type"]) {
  if (type === "phone") return "phone-pad" as const;
  if (type === "email") return "email-address" as const;
  if (type === "number") return "decimal-pad" as const;
  return "default" as const;
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.bg,
  },
  textarea: {
    minHeight: 96,
    textAlignVertical: "top",
  },
  switchRow: {
    alignItems: "flex-start",
  },
  options: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.bg,
  },
  chipOn: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    color: colors.text,
    fontSize: 14,
  },
  chipTextOn: {
    color: colors.primaryFg,
  },
  empty: {
    color: colors.muted,
    fontSize: 14,
  },
});
