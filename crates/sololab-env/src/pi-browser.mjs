export default function setup(pi) {
  const config = process.env.SOLOLAB_PI_BROWSER;
  delete process.env.SOLOLAB_PI_BROWSER;
  if (!config || !pi.registerMcpServer) return;
  const { name, command, args, env } = JSON.parse(config);
  pi.registerMcpServer(name, {
    command, args, exposure: "direct",
    env: Object.fromEntries(env.map(({ name, value }) => [name, value])),
  });
}
