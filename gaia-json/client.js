([numeric, strings]) => {
    // Keep control values as strings when returning them to the test harness.
    const data = JSON.parse(numeric);
    const asText = JSON.parse(strings);
    const revived = JSON.parse(numeric, (key, value, context) =>
        key === "source_id" ? context.source : value
    );
    return data.map(({source_id: id}, i) => {
        const returned = JSON.stringify(id);
        return {
            stored: BigInt(id).toString(),
            returned,
            js_equal: JSON.parse(returned) === id,
            late_string: String(id),
            original_token: revived[i].source_id,
            sql_text: asText[i].source_id
        };
    });
}
