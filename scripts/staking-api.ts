import axios from "axios";

export const stakingApi = axios.create({
  baseURL: "http://localhost:3000",
});
