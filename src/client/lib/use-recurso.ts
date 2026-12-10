import { useCallback, useEffect, useRef, useState } from "preact/hooks";

/** Carrega um recurso com os três estados: carregando, erro e dado. */
export function useRecurso<T>(carregar: () => Promise<T>, chave = "") {
  const ref = useRef(carregar);
  ref.current = carregar;
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  const recarregar = useCallback(async () => {
    setCarregando(true);
    setErro("");
    try {
      setDados(await ref.current());
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível carregar.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void recarregar();
  }, [chave, recarregar]);

  return { dados, erro, carregando, recarregar, setDados, setErro };
}
