const PLAYER_SCRIPT_CACHE = new Map();
const SIGNATURE_CACHE = new Map();
const N_CACHE = new Map();

export async function resolveStreamUrl(option, playerUrl) {
  if (!option) {
    throw new Error("Missing stream option.");
  }
  const raw = option.raw || {};
  const cipherText = option.signatureCipher || raw.signatureCipher || raw.cipher || null;
  let url = option.url || raw.url || null;
  let cipherParams = null;

  if (cipherText) {
    cipherParams = parseQuery(cipherText);
    url = url || cipherParams.url;
  }

  if (!url) {
    throw new Error("Stream URL is unavailable.");
  }

  const decodedUrl = safeDecode(url);
  const urlInstance = new URL(decodedUrl);

  if (cipherParams?.s) {
    if (!playerUrl) {
      throw new Error("Player script URL missing for signature deciphering.");
    }
    const decipher = await getSignatureDecipher(playerUrl);
    const signature = decipher(cipherParams.s);
    const paramName = cipherParams.sp || "sig";
    urlInstance.searchParams.set(paramName, signature);
  }

  if (urlInstance.searchParams.has("n")) {
    if (playerUrl) {
      const transformer = await getNTransformer(playerUrl);
      if (transformer) {
        const nValue = urlInstance.searchParams.get("n");
        if (!nValue) {
          return urlInstance.toString();
        }
        const transformed = transformer(nValue);
        if (typeof transformed === "string") {
          urlInstance.searchParams.set("n", transformed);
        }
      }
    }
  }

  return urlInstance.toString();
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch (error) {
    return value;
  }
}

function parseQuery(queryString) {
  const params = new URLSearchParams(queryString);
  return {
    url: params.get("url"),
    s: params.get("s"),
    sp: params.get("sp"),
  };
}

async function getSignatureDecipher(playerUrl) {
  const url = normalizePlayerUrl(playerUrl);
  if (!url) {
    throw new Error("Invalid player script URL.");
  }
  if (SIGNATURE_CACHE.has(url)) {
    return SIGNATURE_CACHE.get(url);
  }

  const script = await loadPlayerScript(url);
  const functionName = findSignatureFunctionName(script);
  if (!functionName) {
    throw new Error("Failed to locate signature function in player script.");
  }

  const expression = extractFunctionExpression(script, functionName);
  if (!expression) {
    throw new Error("Unable to extract signature function expression.");
  }

  const helperName = detectHelperName(expression, script);
  const helperLiteral = helperName ? extractObjectLiteral(script, helperName) : null;

  const decipher = buildCallable(expression, helperName, helperLiteral);
  SIGNATURE_CACHE.set(url, decipher);
  return decipher;
}

async function getNTransformer(playerUrl) {
  const url = normalizePlayerUrl(playerUrl);
  if (!url) {
    return null;
  }
  if (N_CACHE.has(url)) {
    return N_CACHE.get(url);
  }

  const script = await loadPlayerScript(url);
  const functionName = findNFunctionName(script);
  if (!functionName) {
    N_CACHE.set(url, null);
    return null;
  }

  const expression = extractFunctionExpression(script, functionName);
  if (!expression) {
    N_CACHE.set(url, null);
    return null;
  }

  const helperName = detectHelperName(expression, script);
  const helperLiteral = helperName ? extractObjectLiteral(script, helperName) : null;
  const transformer = buildCallable(expression, helperName, helperLiteral);
  N_CACHE.set(url, transformer);
  return transformer;
}

async function loadPlayerScript(url) {
  if (PLAYER_SCRIPT_CACHE.has(url)) {
    return PLAYER_SCRIPT_CACHE.get(url);
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch player script (${response.status}).`);
  }
  const text = await response.text();
  PLAYER_SCRIPT_CACHE.set(url, text);
  return text;
}

function normalizePlayerUrl(url) {
  if (!url) {
    return null;
  }
  if (url.startsWith("http")) {
    return url;
  }
  if (url.startsWith("//")) {
    return `https:${url}`;
  }
  if (url.startsWith("/")) {
    return `https://www.youtube.com${url}`;
  }
  return url;
}

function findSignatureFunctionName(script) {
  const patterns = [
    /\.sig\|\|([\w$]+)\(\w\.s\)/,
    /\.sig\|\|([\w$]+)\(decodeURIComponent\(\w\.s\)\)/,
    /return\s+[\w$]+\.sig\?\w+:([\w$]+)\(\w+\)/,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(script);
    if (match?.[1]) {
      return match[1];
    }
  }
  return null;
}

function findNFunctionName(script) {
  const patterns = [
    /\.n\s*&&\s*\(\w=([\w$]+)\(\w\)\)/,
    /['"]n['"]\s*,\s*([\w$]+)\(\w\)/,
    /\b([\w$]{2})\(\w\)\s*;\s*if\(\w\.length\)/,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(script);
    if (match?.[1]) {
      return match[1];
    }
  }
  return null;
}

function extractFunctionExpression(script, name) {
  const directPattern = new RegExp(`${name}=function\\(([^)]*)\\)`, "s");
  const directMatch = directPattern.exec(script);
  if (directMatch) {
    const params = directMatch[1];
    const openBrace = script.indexOf("{", directMatch.index + directMatch[0].length);
    if (openBrace === -1) {
      return null;
    }
    const body = extractBalancedBlock(script, openBrace);
    if (body) {
      return `function(${params})${body}`;
    }
  }

  const declarationPattern = new RegExp(`function ${name}\\(([^)]*)\\)`, "s");
  const declarationMatch = declarationPattern.exec(script);
  if (declarationMatch) {
    const params = declarationMatch[1];
    const openBrace = script.indexOf("{", declarationMatch.index + declarationMatch[0].length);
    if (openBrace === -1) {
      return null;
    }
    const body = extractBalancedBlock(script, openBrace);
    if (body) {
      return `function(${params})${body}`;
    }
  }

  const objectPattern = new RegExp(`${name}:function\\(([^)]*)\\)`, "s");
  const objectMatch = objectPattern.exec(script);
  if (objectMatch) {
    const params = objectMatch[1];
    const openBrace = script.indexOf("{", objectMatch.index + objectMatch[0].length);
    if (openBrace === -1) {
      return null;
    }
    const body = extractBalancedBlock(script, openBrace);
    if (body) {
      return `function(${params})${body}`;
    }
  }

  return null;
}

function detectHelperName(expression, script) {
  const candidates = new Set();
  const dotMatches = expression.matchAll(/([\w$]{2})\./g);
  for (const match of dotMatches) {
    const candidate = match[1];
    if (isCommonIdentifier(candidate)) {
      continue;
    }
    if (hasHelperDefinition(script, candidate)) {
      candidates.add(candidate);
    }
  }

  const bracketMatches = expression.matchAll(/([\w$]{2})\[/g);
  for (const match of bracketMatches) {
    const candidate = match[1];
    if (isCommonIdentifier(candidate)) {
      continue;
    }
    if (hasHelperDefinition(script, candidate)) {
      candidates.add(candidate);
    }
  }

  return candidates.values().next().value || null;
}

function hasHelperDefinition(script, name) {
  const patterns = [
    new RegExp(`var ${name}=\\{`),
    new RegExp(`let ${name}=\\{`),
    new RegExp(`const ${name}=\\{`),
  ];
  return patterns.some((pattern) => pattern.test(script));
}

function isCommonIdentifier(name) {
  return ["Math", "Object", "Array"].includes(name);
}

function extractObjectLiteral(script, name) {
  const index = findHelperStart(script, name);
  if (index === -1) {
    return null;
  }
  const start = script.indexOf("{", index);
  if (start === -1) {
    return null;
  }
  const block = extractBalancedBlock(script, start);
  return block;
}

function findHelperStart(script, name) {
  const patterns = [`var ${name}=`, `let ${name}=`, `const ${name}=`];
  for (const pattern of patterns) {
    const position = script.indexOf(pattern);
    if (position !== -1) {
      return position + pattern.length - 1;
    }
  }
  return -1;
}

function extractBalancedBlock(script, startIndex) {
  let depth = 0;
  let i = startIndex;
  let inString = false;
  let stringChar = "";
  let previous = "";
  let start = -1;

  while (i < script.length) {
    const char = script[i];
    if (inString) {
      if (char === stringChar && previous !== "\\") {
        inString = false;
      }
    } else {
      if (char === "\"" || char === "'" || char === "`") {
        inString = true;
        stringChar = char;
      } else if (char === "{") {
        if (depth === 0) {
          start = i;
        }
        depth += 1;
      } else if (char === "}") {
        depth -= 1;
        if (depth === 0 && start !== -1) {
          return script.slice(start, i + 1);
        }
      }
    }
    previous = char;
    i += 1;
  }
  return null;
}

function buildCallable(expression, helperName, helperLiteral) {
  const sanitizedExpression = expression.trim().replace(/;$/, "");
  let code = "";
  if (helperName && helperLiteral) {
    code += `const ${helperName} = ${helperLiteral};\n`;
  }
  code += `return (${sanitizedExpression});`;
  const factory = new Function(code);
  const callable = factory();
  if (typeof callable !== "function") {
    throw new Error("Extracted callable is not a function.");
  }
  return (input) => callable(String(input));
}
