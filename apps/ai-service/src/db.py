import psycopg
from psycopg_pool import ConnectionPool
from typing import Any, LiteralString, Self


class PostgresDB:
    
    def __init__(self, connection_pool: ConnectionPool[psycopg.Connection[Any]]):
        self.pool = connection_pool
        # return

    def insert(self, query: LiteralString, params: tuple[Any, ...]):
        with self.pool.connection() as conn:
            with conn.cursor() as cur:
                cur.execute(query, params)
                return None
                
        
    def select(self, query: LiteralString, params: tuple[Any, ...]):
        
        with self.pool.connection() as conn:
            with conn.cursor() as cur:
                cur.execute(query, params)
                return cur.fetchall()
        


def create_postgress_pool(conn: str) -> ConnectionPool[psycopg.Connection[Any]]:
    return ConnectionPool(
        conninfo=conn,
        min_size=2,
        max_size=10,
        open=False, 
    )  