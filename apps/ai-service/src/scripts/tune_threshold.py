from pydantic import BaseModel
from kb_repository import search_chunks, RetrievedChunk
from embeddings import GeminiEmbedder
from config import require_env, create_gemini_client, gemini_timeout_ms, CONFIG
import asyncio
import psycopg
from db import create_postgress_pool, PostgresDB
from config import CONFIG
from google import genai


class ThresholdQuestions(BaseModel):
    question: str
    title: str | None = None
    
class GatherResult(BaseModel):
    chunks: list[RetrievedChunk]
    is_good_question: bool

goodQuestions: list[ThresholdQuestions] = [
    ThresholdQuestions(
        question='Can I return my headphones after 40 days?',
        title="refund-policy"),
    ThresholdQuestions(
        question='How much does standard shipping cost?',
        title="shipping-policy"),
    ThresholdQuestions(
        question='My cable stopped working after 8 months?',
        title="warranty-policy"),
    ThresholdQuestions(
        question='How do I cancel my subscription?',
        title="billing-policy"),
    ThresholdQuestions(
        question='Why is there a pending charge on my card?',
        title="billing-policy"),
    ThresholdQuestions(
        question='Can I change my delivery address?',
        title='shipping-policy'),
    ThresholdQuestions(
        question='Do you ship to Mars?',
        title=None),
    ThresholdQuestions(
        question="What's your CEO's name?",
        title=None),
]

async def gather(question: ThresholdQuestions, client: genai.Client, db: PostgresDB) -> GatherResult:  
    embeddings = GeminiEmbedder(client, CONFIG.MODEL).embed_query(question.question)
    return GatherResult(chunks=search_chunks(embeddings, 3, db), is_good_question=True if question.title != None else False)

async def Tune_Threshold():
    client = create_gemini_client(require_env("GEMINI_API_KEY"), gemini_timeout_ms())
            
    with create_postgress_pool(CONFIG.CONN) as db_pool:
        db_pool.open(wait=True)
        db = PostgresDB(db_pool)
        threshold = await asyncio.gather(*(gather(qu, client, db) for qu in goodQuestions))

    highest_top_one: float | None = None
    lowest_top_one: float | None = None

    print(f"{'question':<45} {'expected':<16} {'top-1':<16} {'distance':>8}  ok")
    print("-" * 95)
    for q, item in zip(goodQuestions, threshold):
        top = item.chunks[0]
        if q.title is None:
            mark = "off-topic"
        else:
            mark = "✓" if top.document_id == q.title else "✗ wrong doc"
        print(f"{q.question:<45} {str(q.title):<16} {top.document_id:<16} {top.distance:>8.3f}  {mark}")
    print()

    for item in threshold:
        
        if item.is_good_question:    
            if highest_top_one == None:
                highest_top_one = item.chunks[0].distance
            
            if highest_top_one != None and item.chunks[0].distance > highest_top_one:
                highest_top_one = item.chunks[0].distance
            
        if not item.is_good_question:
            if lowest_top_one == None:
                lowest_top_one = item.chunks[0].distance
            
            if lowest_top_one != None and item.chunks[0].distance < lowest_top_one:
                lowest_top_one = item.chunks[0].distance
            
                
    if highest_top_one == None or lowest_top_one == None:
        raise ValueError("Can't have a threshold of None")
    
    print(f"A (worst on-topic top-1):  {highest_top_one:.3f}")
    print(f"B (best off-topic top-1):  {lowest_top_one:.3f}")

    if highest_top_one >= lowest_top_one:
        print(f"WARNING: overlap, A ({highest_top_one:.3f}) >= B ({lowest_top_one:.3f}). "
              "Threshold alone can't separate these; the prompt's grounding rule must catch the rest.")

    midpoint = (highest_top_one + lowest_top_one) / 2
    print(f"midpoint:                  {midpoint:.3f}")
    return midpoint


if __name__ == "__main__":
    asyncio.run(Tune_Threshold())