import { useState, useEffect } from "react";
import { json } from "@remix-run/node";
import { useLoaderData, useSubmit, useNavigation, useActionData } from "@remix-run/react";
import { Page, Layout, Card, FormLayout, TextField, Banner } from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { ENGRAVING_SETTING_KEYS } from "../utils/engraving.server";
import { DEFAULT_MAX_CHARS } from "../utils/engraving";

const DEFAULTS = { price: "", maxChars: String(DEFAULT_MAX_CHARS), invoicePrefix: "ENG-", startSerial: "1000" };

function validate(values) {
    const errors = {};
    const price = Number(values.price);
    const maxChars = Number(values.maxChars);
    const serial = Number(values.startSerial);
    if (!values.price.trim() || !Number.isFinite(price) || price <= 0) errors.price = "Enter a price above 0.";
    if (!Number.isInteger(maxChars) || maxChars < 1 || maxChars > 200) errors.maxChars = "Enter a whole number from 1 to 200.";
    if (!Number.isInteger(serial) || serial < 1) errors.startSerial = "Enter a whole number of 1 or more.";
    return errors;
}

export const loader = async ({ request }) => {
    await authenticate.admin(request);
    const rows = await prisma.setting.findMany({
        where: { key: { in: Object.values(ENGRAVING_SETTING_KEYS) } },
    });
    const map = Object.fromEntries(rows.map(r => [r.key, r.value]));
    return json(Object.fromEntries(
        Object.entries(ENGRAVING_SETTING_KEYS).map(([field, key]) => [field, map[key] ?? DEFAULTS[field]])
    ));
};

export const action = async ({ request }) => {
    await authenticate.admin(request);
    const formData = await request.formData();
    const values = Object.fromEntries(
        Object.keys(ENGRAVING_SETTING_KEYS).map(field => [field, String(formData.get(field) ?? "")])
    );
    const errors = validate(values);
    if (Object.keys(errors).length) return json({ errors }, { status: 400 });

    await Promise.all(Object.entries(ENGRAVING_SETTING_KEYS).map(([field, key]) =>
        prisma.setting.upsert({
            where: { key },
            update: { value: values[field] },
            create: { key, value: values[field] },
        })
    ));
    return json({ success: true });
};

export default function EngravingSettingsPage() {
    const data = useLoaderData();
    const actionData = useActionData();
    const submit = useSubmit();
    const navigation = useNavigation();
    const [values, setValues] = useState(data);

    useEffect(() => setValues(data), [data]);

    const errors = actionData?.errors || {};
    const field = (name) => ({
        value: values[name],
        onChange: (value) => setValues(prev => ({ ...prev, [name]: value })),
        error: errors[name],
        autoComplete: "off",
    });

    return (
        <Page
            backAction={{ content: "Settings", url: "/app/settings" }}
            title="Engraving"
            primaryAction={{
                content: "Save changes",
                onAction: () => submit(values, { method: "post" }),
                loading: navigation.state === "submitting",
            }}
        >
            <Layout>
                {actionData?.success && (
                    <Layout.Section><Banner tone="success" title="Settings saved successfully." /></Layout.Section>
                )}
                <Layout.Section>
                    <Card>
                        <FormLayout>
                            <TextField label="Price per engraved unit (₹, GST included)" type="number" min={0} {...field("price")} />
                            <TextField label="Max characters per engraving" type="number" min={1} {...field("maxChars")} />
                            <FormLayout.Group>
                                <TextField label="Engraving invoice prefix" {...field("invoicePrefix")} />
                                <TextField label="Next engraving invoice serial" type="number" min={1} {...field("startSerial")} />
                            </FormLayout.Group>
                        </FormLayout>
                    </Card>
                </Layout.Section>
            </Layout>
        </Page>
    );
}
