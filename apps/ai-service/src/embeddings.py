from ingestion import Chunk
from pathlib import Path
from google import genai
from google.genai import types
from google.genai.types import ContentEmbedding
from config import gemini_timeout_ms, require_env, create_gemini_client
from kb_repository import search_chunks

class GeminiEmbedder:
    
    def __init__(self, client: genai.Client, model: str):
        self.client = client
        self.model = model
        
    def geminiEmbedder(self, content: list[str], task_type: str) -> list[list[float]]:
        response = self.client.models.embed_content(
            model=self.model,
            contents=content,
            config=types.EmbedContentConfig(output_dimensionality=768, task_type=task_type)
        )
        
        if not response.embeddings:
            raise ValueError("Gemini API returned no embeddings.")
        
        if len(response.embeddings) != len(content):
            raise ValueError('Number of Embeddings is not the same length as number of chunks')
        
        embeddings: list[list[float]] = []
        for vector in response.embeddings:
            if not vector.values:
                raise ValueError('Gemini API returned no embeddings.')

            if len(vector.values) != 768:
                raise ValueError('Vector is not 768 long')
            
            embeddings.append(vector.values)    
            
        if len(response.embeddings) != len(content):
            raise ValueError('Number of Embeddings is not the same length as number of chunks')
            
        return embeddings    
        
    def embed_query(self, text: str) -> list[float]:

        return self.geminiEmbedder([text], "RETRIEVAL_QUERY")[0]        

    
    def embed_documents(self, chunks: list[Chunk]) -> list[list[float]]:
        
        texts = [c.content for c in chunks]
        return self.geminiEmbedder(texts, "RETRIEVAL_DOCUMENT")


# if __name__ == "__main__":
#     # load_dotenv()
#     conn = require_env("DATABASE_URL")
#     # path = Path(__file__).resolve().parent.parent / "knowledge_base"
#     model = require_env("GEMINI_EMBEDDING_MODEL")
#     client = create_gemini_client(require_env("GEMINI_API_KEY"), gemini_timeout_ms())
    
#     # docs = load_documents(path)
#     # chunks = chunk_document(docs[0].body, docs[0].title)
#     # embeddings = GeminiEmbedder(client, model).embed_documents(chunks)
#     embed = GeminiEmbedder(client, model).embed_query('Can i return my headphones after 40 days?')
#     chunk = search_chunks(embed, 3, conn)
#     print(chunk)
#     # print(save_document(conn, docs[0], chunks, embeddings, model))