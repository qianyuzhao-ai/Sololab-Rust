(async () => {
  const report = await axe.run(document, {
    iframes: false, resultTypes: ["violations", "incomplete"],
  });
  return {
    violations: report.violations.slice(0, 100).map(rule => ({
      id: rule.id, impact: rule.impact || "unknown", help: rule.help,
      description: rule.description, nodesCount: rule.nodes.length,
      targets: rule.nodes.slice(0, 5).map(node => node.target.join(" ").slice(0, 220)),
    })),
    incompleteCount: report.incomplete.length,
    raw: null,
  };
})()
