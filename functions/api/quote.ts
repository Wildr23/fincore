interface PagesContext {
  request: Request;
}

interface YahooChartMeta {
  symbol?: string;
  currency?: string;
  regularMarketPrice?: number;
  chartPreviousClose?: number;
  previousClose?: number;
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: YahooChartMeta;
    }>;
    error?: {
      code?: string;
      description?: string;
    } | null;
  };
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

export const onRequestOptions = async (): Promise<Response> =>
  new Response(null, {
    status: 204,
    headers: CORS_HEADERS,
  });

export const onRequestGet = async (context: PagesContext): Promise<Response> => {
  const url = new URL(context.request.url);
  const rawSymbol = url.searchParams.get('symbol') ?? '';
  const symbol = rawSymbol.trim().toUpperCase();

  if (!/^[A-Z0-9.-]{1,15}$/.test(symbol)) {
    return jsonResponse(
      { error: 'Invalid or missing "symbol" query parameter.' },
      400,
    );
  }

  const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`;

  try {
    const upstream = await fetch(yahooUrl, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0',
      },
    });

    if (!upstream.ok) {
      return jsonResponse(
        { error: `Yahoo Finance upstream returned ${upstream.status}.` },
        upstream.status === 404 ? 404 : 502,
      );
    }

    const payload = (await upstream.json()) as YahooChartResponse;
    const meta = payload.chart?.result?.[0]?.meta;
    const price = meta?.regularMarketPrice;

    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
      return jsonResponse(
        { error: `Quote not found for symbol "${symbol}".` },
        404,
      );
    }

    const prevClose = meta?.chartPreviousClose ?? meta?.previousClose;
    const hasPrevClose =
      typeof prevClose === 'number' && Number.isFinite(prevClose) && prevClose > 0;
    const changePct = hasPrevClose
      ? ((price - prevClose) / prevClose) * 100
      : undefined;

    return jsonResponse(
      {
        ticker: symbol,
        priceUsd: price,
        previousCloseUsd: hasPrevClose ? prevClose : undefined,
        changePct,
        currency: meta?.currency ?? 'USD',
        source: 'yahoo_proxy',
        updatedAt: new Date().toISOString(),
      },
      200,
      {
        'Cache-Control': 'public, max-age=300',
      },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upstream fetch failed.';
    return jsonResponse({ error: message }, 502);
  }
};
