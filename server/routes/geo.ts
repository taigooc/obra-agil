import { z } from "zod";
import { geoLimiter } from "../lib/limits.ts";
import { alignNeighborhood } from "../lib/neighborhoods.ts";
import { locateAddress, lookupCep, reversePlace, searchPlaces } from "../lib/places.ts";
import { route } from "../lib/route.ts";

const credit = "Busca de endereço por Geoapify (https://www.geoapify.com/). CEP por ViaCEP. Mapa por OpenFreeMap, © OpenMapTiles, dados do OpenStreetMap.";

export const geoRoutes = [
  route({
    method: "get",
    path: "/geo/search",
    tag: "Explore",
    summary: "Buscar um endereço",
    description: credit,
    auth: "none",
    middleware: [geoLimiter],
    query: z.object({ q: z.string().trim().min(3).max(160) }),
    responses: { 200: { description: "Endereços encontrados" } },
    handler: async ({ query }) => ({ results: await searchPlaces(query.q) }),
  }),
  route({
    method: "get",
    path: "/geo/reverse",
    tag: "Explore",
    summary: "Endereço de um ponto no mapa",
    description: credit,
    auth: "none",
    middleware: [geoLimiter],
    query: z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) }),
    responses: { 200: { description: "Endereço do ponto" } },
    handler: async ({ query }) => reversePlace(query.lat, query.lng),
  }),
  route({
    method: "get",
    path: "/geo/cep",
    tag: "Explore",
    summary: "Completar um CEP",
    description: "O CEP vem do ViaCEP. A posição na rua vem do Geoapify.",
    auth: "none",
    middleware: [geoLimiter],
    query: z.object({ cep: z.string().trim().max(12) }),
    responses: { 200: { description: "Endereço do CEP, ou null" } },
    handler: async ({ query }) => ({ place: await lookupCep(query.cep) }),
  }),
  route({
    method: "get",
    path: "/geo/locate",
    tag: "Explore",
    summary: "Localizar rua, número e cidade",
    description: credit,
    auth: "none",
    middleware: [geoLimiter],
    query: z.object({
      cep: z.string().trim().max(12).optional(),
      street: z.string().trim().max(80).optional(),
      number: z.string().trim().max(12).optional(),
      area: z.string().trim().max(80).optional(),
      city: z.string().trim().max(80).optional(),
      state: z.string().trim().max(40).optional(),
    }),
    responses: { 200: { description: "Endereços com rua, número e bairro alinhados" } },
    handler: async ({ query }) => ({ results: await locateAddress(query) }),
  }),
  route({
    method: "get",
    path: "/geo/neighborhood",
    tag: "Explore",
    summary: "Bairro correspondente a um ponto",
    description:
      "O mapa aberto guarda muitos bairros só como um ponto e espalha o nome por uma caixa de vários quilômetros. " +
      "Esta rota usa o ponto mapeado mais próximo, até 1,5 km, e pode encostar o pino no trecho da rua que passa por esse bairro.",
    auth: "none",
    middleware: [geoLimiter],
    query: z.object({
      lat: z.coerce.number().min(-90).max(90),
      lng: z.coerce.number().min(-180).max(180),
      street: z.string().trim().max(80).optional(),
      bias: z.string().trim().max(80).optional(),
    }),
    responses: { 200: { description: "Nome do bairro e o ponto ajustado" } },
    handler: async ({ query }) => alignNeighborhood(query),
  }),
];
