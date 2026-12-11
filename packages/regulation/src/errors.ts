export class RegulationPackError extends Error {
  readonly problems: string[];
  constructor(message: string, problems: string[]) {
    super(`${message}:\n- ${problems.join("\n- ")}`);
    this.name = "RegulationPackError";
    this.problems = problems;
  }
}
