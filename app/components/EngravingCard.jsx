import { useState, useEffect } from "react";
import { useFetcher } from "@remix-run/react";
import {
    Card, BlockStack, InlineStack, Text, Button, Modal, Checkbox, TextField, Banner, Box,
} from "@shopify/polaris";
import { validateQty, validateText } from "../utils/engraving";

const inr = (amount) => `₹${amount.toFixed(2)}`;

export default function EngravingCard({ items, engravings, config, locked }) {
    const fetcher = useFetcher();
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState({});
    const [showErrors, setShowErrors] = useState(false);
    const [serverError, setServerError] = useState(null);
    const { price, maxChars } = config;

    const openModal = () => {
        setDraft(Object.fromEntries(items.map(item => {
            const units = engravings.find(e => e.lineItemKey === item.key)?.units || [];
            const texts = units.slice(0, item.quantity);
            return [item.key, { checked: texts.length > 0, qty: String(texts.length || 1), texts }];
        })));
        setShowErrors(false);
        setServerError(null);
        setOpen(true);
    };

    const update = (key, patch) => setDraft(prev => ({ ...prev, [key]: { ...prev[key], ...patch } }));

    // Number of text boxes to show for a row (none while the qty is invalid).
    const unitCount = (item) => {
        const row = draft[item.key];
        return row?.checked && !validateQty(row.qty, item.quantity) ? Number(row.qty) : 0;
    };

    const unitTexts = (item) =>
        Array.from({ length: unitCount(item) }, (_, i) => draft[item.key].texts[i] || "");

    const handleSave = () => {
        const invalid = items.some(item => {
            const row = draft[item.key];
            if (!row.checked) return false;
            return validateQty(row.qty, item.quantity) || unitTexts(item).some(t => validateText(t, maxChars));
        });
        if (invalid) {
            setShowErrors(true);
            return;
        }
        setServerError(null);
        const entries = items.map(item => ({ key: item.key, units: unitTexts(item) }));
        fetcher.submit({ intent: "saveEngraving", entries: JSON.stringify(entries) }, { method: "post" });
    };

    useEffect(() => {
        if (fetcher.state !== "idle" || fetcher.data?.intent !== "saveEngraving") return;
        if (fetcher.data.error) {
            setServerError(fetcher.data.error);
        } else {
            setOpen(false);
            shopify.toast.show("Engravings saved");
        }
    }, [fetcher.state, fetcher.data]);

    const total = engravings.reduce((sum, e) => sum + e.units.length * e.unitPrice, 0);

    return (
        <Card>
            <BlockStack gap="300">
                <InlineStack align="space-between" blockAlign="center">
                    <Text variant="headingMd" as="h2">Engravings</Text>
                    <Button onClick={openModal} disabled={locked || !(price > 0 || engravings.length)}>
                        {engravings.length ? "Edit engravings" : "Add engravings"}
                    </Button>
                </InlineStack>

                {locked ? (
                    <Banner tone="info"><p>Engravings are locked because a parcel has been created.</p></Banner>
                ) : !(price > 0) && (
                    <Banner tone="warning"><p>Set an engraving price in Settings → Engraving first.</p></Banner>
                )}

                {engravings.map(e => (
                    <Box key={e.id}>
                        <InlineStack align="space-between" wrap={false}>
                            <Text as="span">{e.units.length} x {e.title}</Text>
                            <Text as="span">{inr(e.units.length * e.unitPrice)}</Text>
                        </InlineStack>
                        {e.units.map((text, i) => (
                            <Text key={i} as="p" tone="subdued">{i + 1}. {text}</Text>
                        ))}
                    </Box>
                ))}

                {engravings.length > 0 ? (
                    <>
                        <InlineStack align="space-between">
                            <Text variant="headingSm" as="h3">Engraving total</Text>
                            <Text variant="headingSm" as="h3">{inr(total)}</Text>
                        </InlineStack>
                        <Text as="p" tone="subdued" variant="bodySm">
                            Billed on a separate engraving invoice. Not included in the order total or COD.
                        </Text>
                    </>
                ) : (
                    <Text as="p" tone="subdued">No engravings.</Text>
                )}
            </BlockStack>

            <Modal
                open={open}
                onClose={() => setOpen(false)}
                title="Engravings"
                primaryAction={{ content: "Save", onAction: handleSave, loading: fetcher.state !== "idle" }}
                secondaryActions={[{ content: "Cancel", onAction: () => setOpen(false) }]}
            >
                <Modal.Section>
                    <BlockStack gap="400">
                        {serverError && <Banner tone="critical"><p>{serverError}</p></Banner>}
                        <Text as="p" tone="subdued">{inr(price)} per engraved unit.</Text>
                        {open && items.map(item => {
                            const row = draft[item.key];
                            if (!row) return null;
                            return (
                                <BlockStack key={item.key} gap="200">
                                    <Checkbox
                                        label={`${item.title} (qty ${item.quantity})`}
                                        checked={row.checked}
                                        onChange={(checked) => update(item.key, { checked })}
                                    />
                                    {row.checked && (
                                        <Box paddingInlineStart="600">
                                            <BlockStack gap="200">
                                                <TextField
                                                    label="Quantity to engrave"
                                                    type="number"
                                                    min={1}
                                                    max={item.quantity}
                                                    value={row.qty}
                                                    onChange={(qty) => update(item.key, { qty })}
                                                    error={validateQty(row.qty, item.quantity) || undefined}
                                                    autoComplete="off"
                                                />
                                                {unitTexts(item).map((text, i) => (
                                                    <TextField
                                                        key={i}
                                                        label={`Engraving text ${i + 1}`}
                                                        value={text}
                                                        maxLength={maxChars}
                                                        showCharacterCount
                                                        error={(showErrors && validateText(text, maxChars)) || undefined}
                                                        onChange={(value) => {
                                                            const texts = [...row.texts];
                                                            texts[i] = value;
                                                            update(item.key, { texts });
                                                        }}
                                                        autoComplete="off"
                                                    />
                                                ))}
                                            </BlockStack>
                                        </Box>
                                    )}
                                </BlockStack>
                            );
                        })}
                    </BlockStack>
                </Modal.Section>
            </Modal>
        </Card>
    );
}
